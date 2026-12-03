// Human-readable byte size, shared by the chat attachment chip (ChatPane) and the
// CODE editor status bar (CodeEditorHost) so a file reads the same size everywhere.
// Units are symbols, not translated prose (SS20 law 9), so this needs no locale key.
//
// Hardened over the two former inline copies it replaces, which each did only three
// tiers with a naive `< 1024 * 1024` cutoff:
//   - adds GB/TB tiers, so a large file no longer overflows as "2048.0 MB";
//   - clamps non-finite / negative input to 0 ("NaN B" / "-5 B" / "Infinity KB"
//     could all leak from the old versions);
//   - floors sub-KB values so a fractional byte count never shows a decimal "B";
//   - fixes the decimal-rounding boundary: 1048575 B is 1023.999… KB, which the old
//     `.toFixed(1)` rendered as "1024.0 KB" — this promotes it to "1.0 MB".
const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const

export function formatBytes(bytes: number): string {
  const value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0
  if (value < 1024) return `${String(Math.floor(value))} B`

  let scaled = value / 1024
  let unit = 1 // start at KB; B is handled above
  while (scaled >= 1024 && unit < UNITS.length - 1) {
    scaled /= 1024
    unit += 1
  }
  // A value that rounds up to 1024.x at one decimal belongs in the next unit
  // (e.g. 1023.999 KB -> "1.0 MB", not "1024.0 KB").
  if (Number(scaled.toFixed(1)) >= 1024 && unit < UNITS.length - 1) {
    scaled /= 1024
    unit += 1
  }
  return `${scaled.toFixed(1)} ${UNITS[unit] ?? 'B'}`
}
