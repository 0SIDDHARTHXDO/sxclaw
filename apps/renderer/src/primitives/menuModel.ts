
export interface AnchoredPlacementInput {
  left: number
  top: number
  bottom: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
  viewportLeft?: number
  viewportTop?: number
  point?: boolean
  submenu?: boolean
}

/** Anchor-aware placement leaves the trigger uncovered when flipping above it. */
export function anchoredPlacement(input: AnchoredPlacementInput): { left: number; top: number; above: boolean } {
  const { width, height, viewportWidth, viewportHeight } = input
  const minX = (input.viewportLeft ?? 0) + 8
  const minY = (input.viewportTop ?? 0) + 8
  const maxX = Math.max(minX, minX + viewportWidth - 16 - width)
  const maxY = Math.max(minY, minY + viewportHeight - 16 - height)
  const below = input.bottom + (input.point ? 0 : 4)
  const above = below + height > minY + viewportHeight - 16 && !input.submenu
  const top = above ? input.top - height - (input.point ? 0 : 4) : below
  const left = input.submenu && input.left + width > minX + viewportWidth - 16 ? input.left - width : input.left
  return { left: Math.round(Math.max(minX, Math.min(maxX, left))), top: Math.round(Math.max(minY, Math.min(maxY, top))), above }
}

/** Repeated letters cycle, while a growing word keeps the current match. */
export function advanceTypeAhead(items: readonly MenuItemModel[], previous: string, key: string, active: number): { buffer: string; index: number } {
  const buffer = previous + key
  const repeated = [...buffer].every((letter) => letter.toLowerCase() === key.toLowerCase())
  return { buffer, index: typeAheadIndex(items, repeated ? key : buffer, repeated ? active : active - 1) }
}

export type MenuItemKind = 'item' | 'separator' | 'group' | 'submenu'

export interface MenuItemModel {
  id: string
  label?: string
  kind?: MenuItemKind
  disabled?: boolean
}

/** True when the row can receive focus / be activated (real items and submenus). */
export function isFocusable(item: MenuItemModel | undefined): boolean {
  if (!item) return false
  const kind = item.kind ?? 'item'
  return (kind === 'item' || kind === 'submenu') && !item.disabled
}

/**
 * The next focusable index from `from` moving by `dir` (+1 down, -1 up), wrapping.
 * Returns -1 when nothing is focusable. `from` of -1 with dir +1 starts at the top.
 */
export function nextEnabledIndex(items: readonly MenuItemModel[], from: number, dir: 1 | -1): number {
  const n = items.length
  if (n === 0) return -1
  for (let step = 1; step <= n; step++) {
    const i = (((from + dir * step) % n) + n) % n
    if (isFocusable(items[i])) return i
  }
  return -1
}

/** First and last focusable indices (Home / End). */
export function edgeIndex(items: readonly MenuItemModel[], edge: 'first' | 'last'): number {
  return edge === 'first' ? nextEnabledIndex(items, -1, 1) : nextEnabledIndex(items, 0, -1)
}

/**
 * Type-ahead: the next focusable item whose label starts with `buffer` (case-insensitive),
 * searching after `from` and wrapping. Returns -1 for no match.
 */
export function typeAheadIndex(items: readonly MenuItemModel[], buffer: string, from: number): number {
  const q = buffer.trim().toLowerCase()
  if (!q) return -1
  const n = items.length
  for (let step = 1; step <= n; step++) {
    const i = (((from + step) % n) + n) % n
    const item = items[i]
    if (isFocusable(item) && (item?.label ?? '').toLowerCase().startsWith(q)) return i
  }
  return -1
}

export interface FlipInput {
  x: number
  y: number
  w: number
  h: number
  vw: number
  vh: number
  margin?: number
}

/**
 * Place a `w`×`h` surface near point (x, y), flipping and clamping so it stays `margin`
 * px inside the `vw`×`vh` viewport. Opens down-right by default; flips up when it would
 * overflow the bottom, and shifts left when it would overflow the right edge.
 */
export function flipPlacement({ x, y, w, h, vw, vh, margin = 8 }: FlipInput): { left: number; top: number } {
  let left = x
  let top = y
  if (left + w > vw - margin) left = Math.max(margin, x - w) // flip to open leftward
  if (left + w > vw - margin) left = Math.max(margin, vw - margin - w) // still overflowing: clamp
  if (left < margin) left = margin
  if (top + h > vh - margin) top = Math.max(margin, y - h) // flip upward
  if (top + h > vh - margin) top = Math.max(margin, vh - margin - h)
  if (top < margin) top = margin
  return { left: Math.round(left), top: Math.round(top) }
}
