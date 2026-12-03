// Egress log model (PRD 3.7). The Privacy popover (opened from the Spine's Egress meter)
// shows "bytes out by destination, each cloud call with time, model, and size, and a
// 'Keep everything on-device' switch that forces local models only." This module is the
// pure, DOM-free half: it turns the flat list of cloud calls into the by-destination
// roll-up the popover draws, sorts the call feed newest-first, and formats a call clock.
// EgressPrivacy.tsx owns the popover chrome and animation. Basename is distinct from the
// PascalCase component to avoid the Windows case-insensitive-FS collision (TS1149).
import { formatBytes } from '../components/format-bytes'

/** One request that left the device (§4.1 "Egress log"). `at` is epoch milliseconds. */
export interface EgressCall {
  id: string
  /** Where the bytes went — a provider or host label, e.g. "Anthropic" or "api.openai.com". */
  destination: string
  /** The model the call used, e.g. "Claude Opus 4.8". */
  model: string
  /** Bytes that left the device on this call. */
  bytes: number
  at: number
}

/** Bytes out to one destination, with its share of the session total (0..1). */
export interface EgressDestinationSummary {
  destination: string
  bytes: number
  calls: number
  share: number
}

export interface EgressSummary {
  totalBytes: number
  totalCalls: number
  /** Destinations, largest first (ties broken by name) — the popover's "bytes by destination". */
  destinations: EgressDestinationSummary[]
}

/**
 * Roll the flat call list up by destination and total it. Non-finite or non-positive
 * `bytes` are floored to 0 so a malformed event can never corrupt the total. Destinations
 * are ordered by bytes descending, then name ascending, so the popover list is stable.
 */
export function summarizeEgress(calls: readonly EgressCall[]): EgressSummary {
  const byDest = new Map<string, { bytes: number; calls: number }>()
  let totalBytes = 0
  for (const call of calls) {
    const bytes = Number.isFinite(call.bytes) && call.bytes > 0 ? Math.floor(call.bytes) : 0
    totalBytes += bytes
    const cur = byDest.get(call.destination) ?? { bytes: 0, calls: 0 }
    cur.bytes += bytes
    cur.calls += 1
    byDest.set(call.destination, cur)
  }
  const destinations: EgressDestinationSummary[] = [...byDest.entries()]
    .map(([destination, agg]) => ({
      destination,
      bytes: agg.bytes,
      calls: agg.calls,
      share: totalBytes > 0 ? agg.bytes / totalBytes : 0,
    }))
    .sort((a, b) => b.bytes - a.bytes || a.destination.localeCompare(b.destination))
  return { totalBytes, totalCalls: calls.length, destinations }
}

/** The call feed, newest first, without mutating the caller's array. */
export function sortCallsNewestFirst(calls: readonly EgressCall[]): EgressCall[] {
  return [...calls].sort((a, b) => b.at - a.at)
}

/** Bytes for a size cell / total, via the shared humaniser (e.g. "1.2 KB", "0 B"). */
export function formatEgressBytes(bytes: number): string {
  return formatBytes(Number.isFinite(bytes) && bytes > 0 ? Math.floor(bytes) : 0)
}

/** A call's local wall-clock time as zero-padded 24-hour "HH:MM" (the popover's "time"). */
export function formatEgressClock(at: number): string {
  const d = new Date(at)
  const hh = `${d.getHours()}`.padStart(2, '0')
  const mm = `${d.getMinutes()}`.padStart(2, '0')
  return `${hh}:${mm}`
}

/**
 * AC-07: with "Keep everything on-device" on, no bytes may leave — the meter and popover
 * read 0 B across every scenario. Callers gate real cloud calls on this; the popover uses
 * it defensively so the on-device state can never render a stale non-zero total.
 */
export function effectiveEgressSummary(summary: EgressSummary, keepOnDevice: boolean): EgressSummary {
  if (!keepOnDevice) return summary
  return { totalBytes: 0, totalCalls: 0, destinations: [] }
}
