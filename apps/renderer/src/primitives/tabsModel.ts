// Tabs model (PRD 13.17). The one part with real logic worth testing on its own: how
// many left-anchored tabs fit before the rest collapse into the "More" dropdown. Pure
// and DOM-free — Tabs.tsx measures the widths and feeds them here. Arrow-key navigation
// reuses menuModel.nextEnabledIndex (tabs map cleanly onto MenuItemModel).

/** Total width of the first `n` tabs including the `gap` between them. */
export function rowWidth(widths: readonly number[], gap: number, n = widths.length): number {
  let sum = 0
  for (let i = 0; i < n && i < widths.length; i++) sum += (widths[i] ?? 0) + (i > 0 ? gap : 0)
  return sum
}

/**
 * How many left-anchored tabs are shown before overflow. Returns `widths.length` when
 * every tab fits (no More button); otherwise reserves `moreW` (+ one gap) for the More
 * trigger and greedily fits as many tabs as the remaining width allows (may be 0).
 */
export function computeVisibleCount(
  widths: readonly number[],
  gap: number,
  containerW: number,
  moreW: number,
): number {
  const n = widths.length
  if (n === 0) return 0
  if (rowWidth(widths, gap) <= containerW) return n
  const budget = containerW - moreW - gap
  let used = 0
  let count = 0
  for (let i = 0; i < n; i++) {
    const add = (count === 0 ? 0 : gap) + (widths[i] ?? 0)
    if (used + add <= budget) {
      used += add
      count++
    } else break
  }
  return count
}
