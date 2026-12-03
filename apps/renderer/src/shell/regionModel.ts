// Region focus order (PRD §4.5 keyboard, §8.5, §15.1). F6 moves focus between the shell
// regions in a fixed order; Shift+F6 reverses. Hidden regions are skipped: the Rail
// disappears in Focus mode, the Inspector is skipped while closed, and toasts join the
// cycle only while visible (§15.1: "Top Chrome, Rail, Stage, Inspector, Spine, and toasts
// when visible"; §2607: "Toasts join the F6 region cycle while visible"). Pure + node-safe.

export type RegionId = 'top-chrome' | 'rail' | 'stage' | 'inspector' | 'spine' | 'toasts'

/** The canonical F6 order (§4.5/§15.1): Top Chrome, Rail, Stage, Inspector, Spine, toasts. */
export const REGION_ORDER: RegionId[] = ['top-chrome', 'rail', 'stage', 'inspector', 'spine', 'toasts']

export interface RegionVisibility {
  /** Rail is hidden in Focus mode (§8.3). */
  rail: boolean
  /** Inspector is skipped when closed (§4.7). */
  inspector: boolean
  /** Toasts join the cycle only while at least one is on screen (§15.1). */
  toasts: boolean
}

/** The regions currently focusable, in order (Top Chrome, Stage, Spine are always on). */
export function visibleRegions(v: RegionVisibility): RegionId[] {
  return REGION_ORDER.filter((r) => {
    if (r === 'rail') return v.rail
    if (r === 'inspector') return v.inspector
    if (r === 'toasts') return v.toasts
    return true
  })
}

/**
 * The next region to focus from `current` moving `dir` (+1 for F6, -1 for Shift+F6),
 * wrapping around and skipping hidden regions. If `current` is itself hidden we start
 * from its position in the full order so focus still advances sensibly.
 */
export function nextRegion(current: RegionId, v: RegionVisibility, dir: 1 | -1): RegionId {
  const visible = visibleRegions(v)
  if (visible.length === 0) return current
  const inVisible = visible.indexOf(current)
  if (inVisible !== -1) {
    const next = (inVisible + dir + visible.length) % visible.length
    return visible[next]!
  }
  // current is hidden: find the nearest visible region in the requested direction.
  const full = REGION_ORDER.indexOf(current)
  const len = REGION_ORDER.length
  for (let step = 1; step <= len; step++) {
    const idx = (((full + dir * step) % len) + len) % len
    const candidate = REGION_ORDER[idx]!
    if (visible.includes(candidate)) return candidate
  }
  return visible[0]!
}
