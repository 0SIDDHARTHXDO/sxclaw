// Display arrangement model (PRD §11.2, point 2). The Computer screen lays out one tile per display
// in the operating system's physical arrangement, scaled so the whole arrangement is a fixed height
// (200 px, or 160 px under a 1280 px container — point 13). This is the pure, DOM-free geometry:
// given each display's virtual-screen bounds, it returns the scaled tile rects, the box size, the
// scale factor, and a stable 1-based number per display (arrangement order, for the "Identify" badge
// in point 8). DisplayArrangement.tsx renders it; this stays node-testable.

/** Fixed arrangement-box height, and the compact height for narrow containers (§11.2 point 13). */
export const ARRANGEMENT_HEIGHT_PX = 200
export const ARRANGEMENT_HEIGHT_COMPACT_PX = 160
/** "Under 1280 px" switches to the compact height. */
export const ARRANGEMENT_COMPACT_MAX_PX = 1280

/** The arrangement box height for a given container width. */
export function arrangementHeight(containerWidth: number): number {
  return containerWidth < ARRANGEMENT_COMPACT_MAX_PX ? ARRANGEMENT_HEIGHT_COMPACT_PX : ARRANGEMENT_HEIGHT_PX
}

export interface DisplayBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface DisplayInput {
  id: string
  name: string
  /** Virtual-screen bounds in OS coordinates (may be negative to the left of / above primary). */
  bounds: DisplayBounds
  primary?: boolean
}

/** "2560 × 1440" from raw device bounds (multiplication sign, not the letter x). */
export function formatResolution(width: number, height: number): string {
  return `${width} × ${height}`
}

/* @APPEND-DISPLAY-MODEL */

export interface DisplayTileLayout {
  id: string
  /** 1-based, arrangement order (top-to-bottom, then left-to-right) — the Identify badge number. */
  index: number
  name: string
  primary: boolean
  resolution: string
  /** Scaled rect within the arrangement box, in px (rounded). */
  left: number
  top: number
  width: number
  height: number
}

export interface ArrangementLayout {
  /** Overall scaled size of the arrangement box, in px. */
  width: number
  height: number
  /** displayHeight → boxHeight scale (screen px per device px). */
  scale: number
  tiles: readonly DisplayTileLayout[]
}

const EMPTY: ArrangementLayout = { width: 0, height: 0, scale: 1, tiles: [] }

/**
 * Scale the OS display arrangement to `targetHeight` px tall and return each tile's scaled rect.
 * The box origin is the arrangement's top-left, so tiles are positioned relative to it (a display
 * left of / above the primary gets a smaller left/top, never negative). Tiles keep aspect exactly.
 */
export function layoutArrangement(
  displays: readonly DisplayInput[],
  targetHeight: number = ARRANGEMENT_HEIGHT_PX,
): ArrangementLayout {
  if (displays.length === 0) return EMPTY

  const minX = Math.min(...displays.map((d) => d.bounds.x))
  const minY = Math.min(...displays.map((d) => d.bounds.y))
  const maxX = Math.max(...displays.map((d) => d.bounds.x + d.bounds.width))
  const maxY = Math.max(...displays.map((d) => d.bounds.y + d.bounds.height))
  const boxW = maxX - minX
  const boxH = maxY - minY
  const scale = boxH > 0 ? targetHeight / boxH : 1

  const ordered = [...displays].sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x)
  const tiles: DisplayTileLayout[] = ordered.map((d, i) => ({
    id: d.id,
    index: i + 1,
    name: d.name,
    primary: d.primary ?? false,
    resolution: formatResolution(d.bounds.width, d.bounds.height),
    left: Math.round((d.bounds.x - minX) * scale),
    top: Math.round((d.bounds.y - minY) * scale),
    width: Math.round(d.bounds.width * scale),
    height: Math.round(d.bounds.height * scale),
  }))

  return { width: Math.round(boxW * scale), height: Math.round(boxH * scale), scale, tiles }
}

