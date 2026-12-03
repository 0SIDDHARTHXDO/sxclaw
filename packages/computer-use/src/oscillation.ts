export interface OscillationSample {
  readonly signature: string
  readonly ok: boolean
}

/**
 * Detects A-B-A-B action oscillation that would otherwise burn the step budget.
 * Two full alternations of the same pair abort the current strategy.
 */
export function detectOscillation(history: readonly OscillationSample[], window = 6): boolean {
  if (history.length < 4) return false
  const slice = history.slice(-window)
  if (slice.length < 4) return false
  const a = slice[0]?.signature
  const b = slice[1]?.signature
  if (a === undefined || b === undefined || a === b) return false
  let pairs = 0
  for (let index = 0; index + 1 < slice.length; index += 2) {
    if (slice[index]?.signature === a && slice[index + 1]?.signature === b) pairs += 1
    else return false
  }
  return pairs >= 2
}

export function detectPingPongFocus(titles: readonly string[]): boolean {
  if (titles.length < 4) return false
  const recent = titles.slice(-4)
  return recent[0] === recent[2] && recent[1] === recent[3] && recent[0] !== recent[1]
}
