export interface BisectCommit {
  readonly hash: string
  readonly subject: string
}

/**
 * Oracle-driven bisect runner. `commits` are ordered oldest-first; the last
 * one is the known-bad tip. `runOracle` returns true when the checked-out
 * tree still passes.
 */
export interface BisectRunner {
  readonly commits: readonly BisectCommit[]
  checkout(hash: string): Promise<void>
  runOracle(): Promise<boolean>
}

export interface BisectResult {
  readonly culprit: BisectCommit
  readonly goodHash: string
  readonly steps: number
}

/**
 * Bisect regression (Phase 8). Binary-searches the commit range for the first
 * commit that fails the oracle. Refuses ranges with no known-good base.
 */
export async function bisectRegression(runner: BisectRunner): Promise<BisectResult | { error: string }> {
  if (runner.commits.length < 2) {
    return { error: 'Bisect needs at least two commits (a known-good base and a bad tip).' }
  }
  let good = 0
  let bad = runner.commits.length - 1
  let steps = 0
  while (good < bad - 1) {
    const mid = Math.floor((good + bad) / 2)
    const commit = runner.commits[mid]
    if (commit === undefined) return { error: 'Bisect range corrupted.' }
    await runner.checkout(commit.hash)
    const passes = await runner.runOracle()
    steps += 1
    if (passes) good = mid
    else bad = mid
  }
  const culprit = runner.commits[bad]
  const goodCommit = runner.commits[good]
  if (culprit === undefined || goodCommit === undefined) {
    return { error: 'Bisect range corrupted.' }
  }
  await runner.checkout(culprit.hash)
  return { culprit, goodHash: goodCommit.hash, steps }
}

/**
 * Delta-debugging (ddmin, simplified) (Phase 8). Shrinks a failing input to a
 * minimal subset that still fails `test`. Deterministic and bounded.
 */
export function deltaDebug<T>(items: readonly T[], test: (subset: readonly T[]) => boolean): readonly T[] {
  let current = [...items]
  let chunkSize = Math.max(2, Math.floor(current.length / 2))
  while (chunkSize >= 1 && current.length > 1) {
    let changed = false
    let start = 0
    while (start < current.length) {
      const chunk = current.slice(start, start + chunkSize)
      const candidate = [...current.slice(0, start), ...current.slice(start + chunkSize)]
      if (candidate.length > 0 && test(candidate)) {
        current = candidate
        changed = true
        chunkSize = Math.max(2, Math.floor(current.length / 2))
        start = 0
        continue
      }
      start += chunk.length
    }
    if (!changed) {
      if (chunkSize >= current.length) break
      chunkSize = Math.min(current.length, chunkSize * 2)
      if (chunkSize >= current.length && current.length > 1) {
        // try single-element complements before giving up
        chunkSize = current.length - 1
      }
    }
  }
  return current
}
