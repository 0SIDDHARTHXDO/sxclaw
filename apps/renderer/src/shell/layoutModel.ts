// Stage grid + responsive layout (PRD §8.2, §8.4, §15.2). Pure: maps a window width
// to the Stage's side/top padding, column gutter, whether the Rail auto-collapses and
// the Inspector overlays instead of pushing, the Inspector's default width, and whether
// Mission Control gains a third column. The <Shell> reads these and sets CSS vars; no DOM.

export interface StageMetrics {
  /** Stage side padding in px. */
  sidePadding: number
  /** Stage top padding in px. */
  topPadding: number
  /** 12-column grid gutter in px. */
  gutter: number
  /** Rail is forced collapsed at this width (§4.6, below 1280). */
  railAutoCollapsed: boolean
  /** Inspector floats over the Stage instead of pushing it (§15.2, below 1280). */
  inspectorOverlay: boolean
  /** Inspector's default width at this width (400 px from 1920, else 360). */
  inspectorDefaultWidth: number
  /** Mission Control shows a third column at 2560 and wider (§15.2). */
  missionThirdColumn: boolean
}

export const MIN_WINDOW_WIDTH = 1180
export const MIN_WINDOW_HEIGHT = 720
/** The Stage never shrinks below this; the Inspector overlays to protect it (§8.1). */
export const MIN_STAGE_WIDTH = 560
/** Below this the Rail auto-collapses and restores when wider again (§4.6). */
export const RAIL_AUTOCOLLAPSE_BELOW = 1280

const BREAKPOINTS: Array<{ min: number; metrics: StageMetrics }> = [
  { min: 2560, metrics: { sidePadding: 48, topPadding: 32, gutter: 32, railAutoCollapsed: false, inspectorOverlay: false, inspectorDefaultWidth: 400, missionThirdColumn: true } },
  { min: 1920, metrics: { sidePadding: 40, topPadding: 24, gutter: 24, railAutoCollapsed: false, inspectorOverlay: false, inspectorDefaultWidth: 400, missionThirdColumn: false } },
  { min: 1440, metrics: { sidePadding: 32, topPadding: 24, gutter: 24, railAutoCollapsed: false, inspectorOverlay: false, inspectorDefaultWidth: 360, missionThirdColumn: false } },
  { min: 1280, metrics: { sidePadding: 24, topPadding: 20, gutter: 16, railAutoCollapsed: false, inspectorOverlay: false, inspectorDefaultWidth: 360, missionThirdColumn: false } },
  { min: 0, metrics: { sidePadding: 16, topPadding: 16, gutter: 16, railAutoCollapsed: true, inspectorOverlay: true, inspectorDefaultWidth: 360, missionThirdColumn: false } },
]
/** Stage padding/gutter and responsive flags for a given window width (§8.2). */
export function stageMetrics(windowWidth: number): StageMetrics {
  const w = Math.max(0, windowWidth)
  for (const bp of BREAKPOINTS) {
    if (w >= bp.min) return bp.metrics
  }
  // Unreachable (last bucket is min 0) but keeps the return type total.
  return BREAKPOINTS[BREAKPOINTS.length - 1]!.metrics
}

/**
 * Width left for the Stage after the Rail and (when open, pushing) the Inspector.
 * When the Inspector overlays it does not subtract; the result is floored at
 * MIN_STAGE_WIDTH so callers can decide to overlay the Inspector to protect it.
 */
export function availableStageWidth(
  windowWidth: number,
  railWidth: number,
  inspectorWidth: number,
  inspectorOpen: boolean,
): number {
  const metrics = stageMetrics(windowWidth)
  const inspectorCost = inspectorOpen && !metrics.inspectorOverlay ? inspectorWidth : 0
  return Math.max(MIN_STAGE_WIDTH, windowWidth - railWidth - inspectorCost)
}

/** Whether opening the Inspector inline (pushing) would starve the Stage below its min. */
export function inspectorMustOverlay(
  windowWidth: number,
  railWidth: number,
  inspectorWidth: number,
): boolean {
  const metrics = stageMetrics(windowWidth)
  if (metrics.inspectorOverlay) return true
  return windowWidth - railWidth - inspectorWidth < MIN_STAGE_WIDTH
}

