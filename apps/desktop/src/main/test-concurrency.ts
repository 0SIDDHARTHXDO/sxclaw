/**
 * Test concurrency policy (TST-002 parallel execution).
 *
 * A single bounded preference (1..4) reused by every run; the default stays conservative at
 * 2. Stored in the existing settings repository (no new database). An ACTIVE run owns the
 * limit it started with: the policy is read only when a run begins.
 */

export const TEST_CONCURRENCY_DEFAULT = 2
export const TEST_CONCURRENCY_MIN = 1
export const TEST_CONCURRENCY_MAX = 4
const STORAGE_KEY = 'tests.concurrency.v1'

export interface ConcurrencyStore {
  get(key: string): unknown
  set(key: string, value: unknown): void
}

export const clampTestConcurrency = (value: unknown): number => {
  const numeric = typeof value === 'number' ? value : Number.NaN
  if (!Number.isFinite(numeric)) return TEST_CONCURRENCY_DEFAULT
  return Math.min(TEST_CONCURRENCY_MAX, Math.max(TEST_CONCURRENCY_MIN, Math.trunc(numeric)))
}

export class TestConcurrencyService {
  readonly #store: ConcurrencyStore

  constructor(store: ConcurrencyStore) {
    this.#store = store
  }

  get(): number {
    try {
      return clampTestConcurrency(this.#store.get(STORAGE_KEY))
    } catch {
      return TEST_CONCURRENCY_DEFAULT
    }
  }

  set(value: unknown): number {
    const clamped = clampTestConcurrency(value)
    this.#store.set(STORAGE_KEY, clamped)
    return clamped
  }
}
