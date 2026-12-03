// Chip model (PRD 13.28). Pure, DOM-free rules the chip primitives rely on: the accessible
// name for a remove button, the visible/overflow split behind a "+N" chip, and where focus
// lands after a chip is removed. Chip.tsx owns the DOM (variants, glyphs, animations).

/** Adding animation duration (scale 0.9→1, spring.snappy); removing collapses over 120 ms. */
export const CHIP_ADD_MS = 160
export const CHIP_REMOVE_MS = 120

/** The accessible name for a chip's remove button, e.g. "Remove Q3-report.pdf". */
export function removeChipLabel(label: string): string {
  return `Remove ${label}`
}

export interface ChipOverflow<T> {
  visible: T[]
  overflow: T[]
  overflowCount: number
}

/**
 * Split chips into the head shown inline and the tail collapsed behind a "+N" chip that
 * opens a popover (13.28). A non-positive `max`, or a list that already fits, overflows
 * nothing.
 */
export function splitChipOverflow<T>(chips: readonly T[], max: number): ChipOverflow<T> {
  if (!(max > 0) || chips.length <= max) {
    return { visible: [...chips], overflow: [], overflowCount: 0 }
  }
  const visible = chips.slice(0, max)
  const overflow = chips.slice(max)
  return { visible, overflow, overflowCount: overflow.length }
}

/**
 * After removing the chip at `index`, which chip index should take focus — the one that
 * slides into its place, or the new last chip when the tail was removed; -1 when the group
 * is now empty. `remainingCount` is the count AFTER removal.
 */
export function focusAfterRemove(index: number, remainingCount: number): number {
  if (remainingCount <= 0) return -1
  return Math.min(Math.max(0, index), remainingCount - 1)
}
