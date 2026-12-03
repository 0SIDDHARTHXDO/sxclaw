import { describe, expect, it } from 'vitest'
import { clampPanelSize } from './panel-size'

/**
 * Contract lock for {@link clampPanelSize}, the single normalizer every
 * resizable shell surface funnels its resize requests through.
 *
 * The four live call sites and their bounds (kept in sync here so a bound that
 * drifts in the store without updating this table is a visible test change):
 *   - right panel   [320, 520]  (store.ts)
 *   - CODE sidebar  [180, 520]  (code-store.ts)
 *   - bottom dock   [120, 700]  (code-store.ts)
 *   - AI dock       [260, 760]  (code-store.ts)
 *
 * Two properties matter and are both asserted below:
 *  1. PARITY — for every finite request the helper returns exactly what the
 *     old inline `Math.round(Math.min(max, Math.max(min, x)))` returned, so the
 *     de-duplication refactor cannot have changed a single stored pixel.
 *  2. SAFETY — a non-finite request (NaN / ±Infinity), which the inline form
 *     let flow through to persist a broken dimension, is pinned to `min`.
 */

/** The bounds actually used by the shell surfaces. */
const BOUNDS: readonly { readonly name: string; readonly min: number; readonly max: number }[] = [
  { name: 'right panel', min: 320, max: 520 },
  { name: 'CODE sidebar', min: 180, max: 520 },
  { name: 'bottom dock', min: 120, max: 700 },
  { name: 'AI dock', min: 260, max: 760 }
]

/** The exact expression the four call sites used before extraction. */
const inline = (x: number, min: number, max: number): number => Math.round(Math.min(max, Math.max(min, x)))

describe('clampPanelSize', () => {
  it('rounds an in-range fractional request to a whole pixel', () => {
    expect(clampPanelSize(400.4, 320, 520)).toBe(400)
    expect(clampPanelSize(400.6, 320, 520)).toBe(401)
    expect(clampPanelSize(400.5, 320, 520)).toBe(401) // Math.round is half-up
  })

  it('clamps a request below the minimum up to the minimum', () => {
    for (const { min, max } of BOUNDS) {
      expect(clampPanelSize(min - 50, min, max)).toBe(min)
      expect(clampPanelSize(-1000, min, max)).toBe(min)
      expect(clampPanelSize(0, min, max)).toBe(min)
    }
  })

  it('clamps a request above the maximum down to the maximum', () => {
    for (const { min, max } of BOUNDS) {
      expect(clampPanelSize(max + 50, min, max)).toBe(max)
      expect(clampPanelSize(100_000, min, max)).toBe(max)
    }
  })

  it('returns the exact bound when the request sits on it', () => {
    for (const { min, max } of BOUNDS) {
      expect(clampPanelSize(min, min, max)).toBe(min)
      expect(clampPanelSize(max, min, max)).toBe(max)
    }
  })

  it('normalizes any non-finite request to the minimum (cannot persist a broken size)', () => {
    for (const { min, max } of BOUNDS) {
      expect(clampPanelSize(Number.NaN, min, max)).toBe(min)
      expect(clampPanelSize(Number.POSITIVE_INFINITY, min, max)).toBe(min)
      expect(clampPanelSize(Number.NEGATIVE_INFINITY, min, max)).toBe(min)
    }
  })

  it('always yields an integer inside the bounds for finite input', () => {
    for (const { min, max } of BOUNDS) {
      for (let requested = min - 100; requested <= max + 100; requested += 0.5) {
        const result = clampPanelSize(requested, min, max)
        expect(Number.isInteger(result)).toBe(true)
        expect(result).toBeGreaterThanOrEqual(min)
        expect(result).toBeLessThanOrEqual(max)
      }
    }
  })

  it('matches the pre-extraction inline expression for every finite request (behavior-preserving)', () => {
    for (const { min, max } of BOUNDS) {
      for (let requested = min - 60; requested <= max + 60; requested += 0.25) {
        expect(clampPanelSize(requested, min, max)).toBe(inline(requested, min, max))
      }
    }
  })

  it('is idempotent — re-clamping a stored size returns the same size', () => {
    for (const { min, max } of BOUNDS) {
      for (const seed of [min - 40, min, (min + max) / 2, max, max + 40, Number.NaN]) {
        const once = clampPanelSize(seed, min, max)
        expect(clampPanelSize(once, min, max)).toBe(once)
      }
    }
  })
})
