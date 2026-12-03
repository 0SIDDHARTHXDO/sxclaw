// Palette usage store (PRD §12.3 frecency + Recent). Pure and DOM-free so it stays node-testable: it turns a
// deterministic, capped LOG of command activations — each {id, at} in epoch ms, with the CALLER supplying the
// clock (never Date.now here) — into the two inputs searchPalette already consumes: a frecency `stats` map
// (UsageStat per id = use-count + last-used) and an ordered, de-duplicated `recent` id list for the empty
// query view. The Shell owns the live log and may read Date.now at the interaction edge; this module is the
// pure projection, so ranking stays reproducible in vitest. Nothing here persists to disk or touches the
// network (§12.5 privacy: palette usage never leaves the device).
import type { UsageStat } from '../palette/paletteSearch'

/** One recorded activation of a palette command. `at` is epoch ms (caller-supplied clock, not Date.now). */
export interface UsageEvent {
  id: string
  at: number
}

/** Cap the log so a long session can't grow it without bound (§7.9 budget); oldest events fall off first. */
export const USAGE_LOG_CAP = 200
/** How many Recent ids the empty-query view lists before Suggested (§12.3). */
export const RECENT_LIMIT = 8

/**
 * Append an activation, newest-last, keeping only the most-recent `cap` events. An empty id or a non-finite
 * `at` is ignored (the log is returned unchanged) so a malformed event can never poison ranking or Recent.
 */
export function recordUsage(
  log: readonly UsageEvent[], id: string, at: number, cap: number = USAGE_LOG_CAP,
): UsageEvent[] {
  if (id === '' || !Number.isFinite(at)) return log.slice()
  const next: UsageEvent[] = [...log, { id, at }]
  return next.length > cap ? next.slice(next.length - cap) : next
}

/** Most-recently-used ids, de-duplicated from the newest end (first hit wins), capped at `limit`. */
export function recentIds(log: readonly UsageEvent[], limit: number = RECENT_LIMIT): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (let i = log.length - 1; i >= 0 && out.length < limit; i--) {
    const id = log[i]?.id
    if (id === undefined || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}
/**
 * Frecency snapshot per id — total use-count plus the latest activation time — in the exact UsageStat shape
 * searchPalette decays with its 14-day half-life. Ids never activated are simply absent from the map.
 */
export function usageStats(log: readonly UsageEvent[]): Record<string, UsageStat> {
  const stats: Record<string, UsageStat> = {}
  for (const ev of log) {
    const prev = stats[ev.id]
    if (prev) {
      prev.count += 1
      if (ev.at > prev.lastUsedAt) prev.lastUsedAt = ev.at
    } else {
      stats[ev.id] = { count: 1, lastUsedAt: ev.at }
    }
  }
  return stats
}
