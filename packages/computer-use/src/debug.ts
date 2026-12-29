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
  for (const index of [good, bad]) {
    const commit = runner.commits[index]
    if (!commit) return { error: 'Bisect range corrupted.' }
    await runner.checkout(commit.hash)
    const passes = await runner.runOracle()
    steps++
    if (index === good && !passes) return { error: 'The starting revision already fails the check.' }
    if (index === bad && passes) return { error: 'The regression did not reproduce at the tip.' }
  }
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
  if (!current.length || !test(current)) return current
  let chunkSize = Math.max(1, Math.floor(current.length / 2))
  while (current.length) {
    let reduced = false
    for (let start = 0; start < current.length; start += chunkSize) {
      const candidate = [...current.slice(0, start), ...current.slice(start + chunkSize)]
      if (!test(candidate)) continue
      current = candidate
      reduced = true
      break
    }
    // Each pass removes input or shrinks the chunk size. A failing set
    // requiring every item terminates after checking every single removal.
    if (!reduced) {
      if (chunkSize === 1) break
      chunkSize = Math.floor(chunkSize / 2)
    }
  }
  return current
}
