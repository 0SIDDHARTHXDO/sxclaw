/**
 * Format an epoch-millisecond timestamp as an absolute "medium date + short
 * time" string, e.g. "Sep 25, 2026, 7:59 PM" — the locale decides the exact
 * shape (that is the point: it carries no translated string of its own, SS20
 * law 9 — a machine-formatted reading, not prose).
 *
 * This is the one calendar-date-plus-clock form the app shows in a couple of
 * places: the transcript's per-message hover title (the unambiguous moment
 * behind a faded time) and the Memory panel's "last indexed / updated" line.
 * Both used to build it inline — one through `new Intl.DateTimeFormat(...)`,
 * the other through `Date.prototype.toLocaleString(...)` — which are equivalent
 * for the same options, but two spellings of one format drift apart over time.
 * Defining it once (RULE E) keeps every surface reading the same moment the
 * same way.
 *
 * @param timestamp epoch milliseconds
 * @returns the localized medium-date, short-time string
 */
export function formatDateTime(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp)
}
