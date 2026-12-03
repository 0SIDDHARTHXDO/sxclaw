import type { EvidenceTier } from './types'

export interface EvidenceRecord {
  readonly at: number
  readonly step: number
  readonly action: string
  readonly tier: EvidenceTier | null
  readonly note: string
}

const TIER_RANK: Record<EvidenceTier, number> = { A: 4, B: 3, C: 2, D: 1 }

/**
 * Evidence store (Phase 5). Keeps the per-task evidence journal and enforces
 * the hard gate: a task may only complete with at least one Tier A or B
 * verification recorded. Tier C/D alone is never strong enough.
 */
export class EvidenceStore {
  readonly #records: EvidenceRecord[] = []

  add(record: Omit<EvidenceRecord, 'at'> & { at?: number }): EvidenceRecord {
    const full: EvidenceRecord = { ...record, at: record.at ?? Date.now() }
    this.#records.push(full)
    return full
  }

  get entries(): readonly EvidenceRecord[] {
    return [...this.#records]
  }

  bestTier(): EvidenceTier | null {
    let best: EvidenceTier | null = null
    for (const record of this.#records) {
      if (record.tier === null) continue
      if (best === null || TIER_RANK[record.tier] > TIER_RANK[best]) best = record.tier
    }
    return best
  }

  /** Hard task-level gate: Tier A or B required. */
  hasStrongEvidence(): boolean {
    return this.#records.some((record) => record.tier === 'A' || record.tier === 'B')
  }

  /** Plain-language journal suitable for the completion report. */
  journal(): string {
    if (this.#records.length === 0) return 'No evidence recorded.'
    return this.#records
      .map((record) => `step ${record.step}: ${record.action} — ${record.tier ?? 'none'} — ${record.note}`)
      .join('\n')
  }
}
