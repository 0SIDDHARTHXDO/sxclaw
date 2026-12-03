// Shared quiet-hours predicate (§33.3). ONE source of truth across BOTH processes,
// so no surface can disagree about "is it quiet right now":
//   • renderer shell ladder (App.tsx) — which interruptive rungs to silence now
//     (completion toast + OS notification, connectivity toasts);
//   • renderer StatusStrip ambient Level-0 indicator — SHOWS suppression is active,
//     so a swallowed alert never looks like a bug;
//   • renderer CODE notifier (code/notification-store.ts) — same gate for CODE toasts;
//   • MAIN schedule notifier (index.ts) — gates the schedule-completed / schedule-failed
//     OS notifications the same way, so a background run can't punch through quiet hours.
// It lives here (shared-contracts, imported by main AND renderer) rather than in either
// process so the window maths can never fork into two drifting copies (RULE A: the
// visible cue is the same truth that acts).
//
// True when `now` (local time) falls inside the user's [from,to) window. The window
// may wrap past midnight (22:00→07:00 — the schema default): then "inside" means
// at/after `from` OR before `to`. Equal from/to is an EMPTY window (never quiet), so
// a mis-set pair can't silently mute everything; unparseable/out-of-range input
// returns false (fail-open — notify/announce rather than swallow). `enabled` gates
// the whole predicate so a disabled schedule is always quiet-free.
export function inQuietHours(enabled: boolean, from: string, to: string, now: Date): boolean {
  if (!enabled) return false
  const parse = (hhmm: string): number | null => {
    const m = /^(\d{2}):(\d{2})$/.exec(hhmm)
    if (m === null) return null
    const h = Number(m[1])
    const min = Number(m[2])
    if (h > 23 || min > 59) return null
    return h * 60 + min
  }
  const fromMin = parse(from)
  const toMin = parse(to)
  if (fromMin === null || toMin === null || fromMin === toMin) return false
  const nowMin = now.getHours() * 60 + now.getMinutes()
  return fromMin < toMin ? nowMin >= fromMin && nowMin < toMin : nowMin >= fromMin || nowMin < toMin
}
