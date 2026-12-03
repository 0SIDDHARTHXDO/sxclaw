/**
 * Deterministic retention planning for the content-addressed checkpoint blob store
 * (arreui §17.4: "14-day / 2 GB configurable … deterministic time/space eviction,
 * retained reference safety"). Pure: it never touches the filesystem, so the eviction
 * rules are unit-tested exactly.
 *
 * Safety invariant: a REFERENCED blob (still named by a checkpoint the ledger keeps) is
 * NEVER a removal candidate, no matter its age or the size cap. Only unreferenced blobs are
 * evicted, oldest first.
 */
export interface BlobEntry {
  readonly hash: string
  readonly size: number
  readonly mtimeMs: number
}

export interface RetentionPolicy {
  readonly now: number
  /** Unreferenced blobs older than this are evicted. */
  readonly maxAgeMs: number
  /** After age eviction, if the surviving bytes exceed this, evict the oldest remaining
   *  unreferenced blobs until under the cap. 0 disables the size rule. */
  readonly maxBytes: number
}

export interface GcPlan {
  /** Hashes to delete (all unreferenced). */
  readonly remove: readonly string[]
  /** Hashes to keep. */
  readonly keep: readonly string[]
  readonly freedBytes: number
  readonly referencedBytes: number
  readonly unreferencedBytes: number
}

export function planCheckpointGc(
  blobs: readonly BlobEntry[],
  referenced: ReadonlySet<string>,
  policy: RetentionPolicy
): GcPlan {
  const referencedBlobs = blobs.filter((blob) => referenced.has(blob.hash))
  const unreferenced = blobs.filter((blob) => !referenced.has(blob.hash))
  const referencedBytes = referencedBlobs.reduce((sum, blob) => sum + blob.size, 0)
  // Oldest first, with a stable tiebreak, so the plan is deterministic.
  const oldestFirst = [...unreferenced].sort((a, b) => a.mtimeMs - b.mtimeMs || a.hash.localeCompare(b.hash))

  const remove = new Set<string>()
  const cutoff = policy.now - policy.maxAgeMs
  for (const blob of oldestFirst) {
    if (blob.mtimeMs <= cutoff) remove.add(blob.hash)
  }

  if (policy.maxBytes > 0) {
    let survivingBytes = referencedBytes + oldestFirst.filter((blob) => !remove.has(blob.hash)).reduce((sum, blob) => sum + blob.size, 0)
    for (const blob of oldestFirst) {
      if (survivingBytes <= policy.maxBytes) break
      if (remove.has(blob.hash)) continue
      remove.add(blob.hash)
      survivingBytes -= blob.size
    }
  }

  const freedBytes = oldestFirst.filter((blob) => remove.has(blob.hash)).reduce((sum, blob) => sum + blob.size, 0)
  return {
    remove: [...remove],
    keep: blobs.filter((blob) => !remove.has(blob.hash)).map((blob) => blob.hash),
    freedBytes,
    referencedBytes,
    unreferencedBytes: unreferenced.reduce((sum, blob) => sum + blob.size, 0)
  }
}
