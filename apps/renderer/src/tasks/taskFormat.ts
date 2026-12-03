// Relative-time and duration formatting for the Tasks screen (§13.11 mono time and duration
// columns; the row accessible name in §11.1 point 15 reads "…, 2 hours ago"). Pure: the caller
// passes `nowMs`, so output is deterministic. Kept apart from taskModel so the ledger logic
// carries no formatting concerns.

const MIN = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000

/** Compact duration: "45s", "1m 20s", "2h 5m". Empty for unknown or non-positive. */
export function formatTaskDuration(ms: number | undefined): string {
  if (ms == null || ms <= 0) return ''
  const totalSec = Math.round(ms / 1000)
  if (totalSec < 60) return `${totalSec}s`
  const totalMin = Math.floor(totalSec / 60)
  if (totalMin < 60) {
    const s = totalSec % 60
    return s ? `${totalMin}m ${s}s` : `${totalMin}m`
  }
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return m ? `${h}h ${m}m` : `${h}h`
}

/** Relative time: "just now", "5m ago", "2h ago", "3d ago", else a short absolute date. */
export function formatRelativeTime(ts: number, nowMs: number): string {
  const diff = nowMs - ts
  if (diff < 0) return 'scheduled'
  if (diff < MIN) return 'just now'
  if (diff < HOUR) return `${Math.floor(diff / MIN)}m ago`
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d ago`
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(ts)
}

/** Long relative form for accessible names: "2 hours ago" (§11.1 point 15). */
export function formatRelativeTimeLong(ts: number, nowMs: number): string {
  const diff = nowMs - ts
  if (diff < 0) return 'scheduled'
  if (diff < MIN) return 'just now'
  if (diff < HOUR) { const m = Math.floor(diff / MIN); return `${m} minute${m === 1 ? '' : 's'} ago` }
  if (diff < DAY) { const h = Math.floor(diff / HOUR); return `${h} hour${h === 1 ? '' : 's'} ago` }
  if (diff < 7 * DAY) { const d = Math.floor(diff / DAY); return `${d} day${d === 1 ? '' : 's'} ago` }
  return new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' }).format(ts)
}
