// Performance tier detection (PRD 7.3-7.6). The main process sends a GpuReport over
// IPC; the renderer resolves a tier from it plus power state, the user's rendering
// mode, GPU-crash count, and live frame-monitor downgrades, then stamps
// `data-tier` on <html>. CSS and components read the attribute; no component checks
// hardware itself (7.3, 16.6 rule 3). The resolution is pure so it is fully testable.

export type Tier = 'A' | 'B' | 'C'
export type RenderingMode = 'auto' | 'maximum' | 'balanced' | 'efficient'

export interface GpuReport {
  gpuCompositing: boolean
  webgl2: boolean
  softwareRenderer: boolean
  vendor?: string
  device?: string
}

export interface TierInput {
  mode: RenderingMode
  gpuCompositing: boolean
  webgl2: boolean
  softwareRenderer: boolean
  onBattery: boolean
  /** 0..1; 1 (full) when unknown or on AC. */
  batteryLevel: number
  balancedOnBattery: boolean
  gpuCrashes: number
  monitorDowngrades: number
}

const RANK: Record<Tier, number> = { A: 0, B: 1, C: 2 }
const BY_RANK: readonly Tier[] = ['A', 'B', 'C']

/** The less capable (higher-rank) of two tiers. */
function worse(a: Tier, b: Tier): Tier {
  return RANK[a] >= RANK[b] ? a : b
}

/** Lower a tier by n steps (A -> B -> C), clamped at C. */
function lowerBy(t: Tier, n: number): Tier {
  const idx = Math.min(2, RANK[t] + Math.max(0, n))
  return BY_RANK[idx] ?? 'C'
}

/** The best tier the hardware alone can sustain, ignoring power and preference. */
export function hardwareTier(i: Pick<TierInput, 'gpuCompositing' | 'webgl2' | 'softwareRenderer'>): Tier {
  if (i.softwareRenderer || !i.gpuCompositing) return 'C'
  if (!i.webgl2) return 'B'
  return 'A'
}

/**
 * Resolve the active tier (7.3-7.6). Precedence: Efficient and Balanced are hard
 * user choices; otherwise start from hardware, apply battery (auto only), then GPU
 * crashes (two -> C), then frame-monitor downgrades. Maximum keeps Tier A whenever
 * hardware allows (skips the battery downgrade) but the monitor may still lower it.
 */
export function chooseTier(i: TierInput): Tier {
  const hw = hardwareTier(i)
  if (i.mode === 'efficient') return 'C'
  if (i.mode === 'balanced') return worse('B', hw)

  let t = hw
  if (i.mode === 'auto' && hw === 'A' && i.onBattery && (i.balancedOnBattery || i.batteryLevel <= 0.4)) {
    t = 'B'
  }
  if (i.gpuCrashes >= 2) t = 'C'
  t = lowerBy(t, i.monitorDowngrades)
  return t
}

const DEFAULT_INPUT: TierInput = {
  mode: 'auto',
  gpuCompositing: true,
  webgl2: true,
  softwareRenderer: false,
  onBattery: false,
  batteryLevel: 1,
  balancedOnBattery: true,
  gpuCrashes: 0,
  monitorDowngrades: 0,
}

/** Build a TierInput from a GpuReport, filling the rest with safe defaults. */
export function inputFromReport(report: GpuReport, overrides: Partial<TierInput> = {}): TierInput {
  return {
    ...DEFAULT_INPUT,
    gpuCompositing: report.gpuCompositing,
    webgl2: report.webgl2,
    softwareRenderer: report.softwareRenderer,
    ...overrides,
  }
}

/**
 * Client-side WebGL2 probe, used only as a fallback when no GpuReport is available
 * yet. Returns false (safe) in any non-DOM or failing context.
 */
export function probeWebgl2(): boolean {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false
  try {
    const canvas = document.createElement('canvas')
    return canvas.getContext('webgl2') !== null
  } catch {
    return false
  }
}

/** Stamp the resolved tier onto <html> so CSS and components can read it. */
export function applyTier(tier: Tier): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.tier = tier
}
