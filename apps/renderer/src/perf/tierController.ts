// Runtime tier controller (PRD §7.3–§7.6). Composes the pure tier resolver (tier.ts) with
// the live frame monitor (frameMonitor.ts) into the single object the DOM layer drives:
// it owns the current TierInput, feeds frame timings to the monitor, and — whenever an
// input changes or the monitor signals a downgrade — re-resolves the tier, stamps
// `data-tier` on <html>, and publishes the effective frame caps (as CSS custom
// properties + data attributes) so CSS and components read caps declaratively and never
// check fps themselves (§7.3, §16.6 rule 3). It NEVER upgrades within a session (the
// monitor only ever lowers). Clock-injected: onFrame receives the timestamp, so the
// controller has no hidden time source and stays deterministic. Not mounted anywhere yet.
import {
  chooseTier,
  applyTier,
  inputFromReport,
  type Tier,
  type TierInput,
  type RenderingMode,
  type GpuReport,
} from './tier'
import { FrameMonitor, yieldedCaps, type FrameCaps } from './frameMonitor'

export interface TierControllerOptions {
  /** Display refresh rate (Hz). Defaults to 60 until the DOM layer reports the real one. */
  refreshHz?: number
  /** Seed overrides for the initial TierInput (mode, power, crashes, …). */
  input?: Partial<TierInput>
}

export interface PowerState {
  onBattery: boolean
  /** 0..1; 1 (full) when unknown or on AC. */
  batteryLevel: number
  balancedOnBattery?: boolean
}

export class TierController {
  private input: TierInput
  private readonly monitor: FrameMonitor
  private refreshHz: number
  private localModelGenerating = false
  private tier!: Tier
  private caps!: FrameCaps
  private readonly listeners = new Set<() => void>()

  constructor(opts: TierControllerOptions = {}) {
    this.refreshHz = opts.refreshHz && opts.refreshHz > 0 ? opts.refreshHz : 60
    this.input = inputFromReport(
      { gpuCompositing: true, webgl2: true, softwareRenderer: false },
      opts.input ?? {},
    )
    this.monitor = new FrameMonitor(this.refreshHz)
    this.resolve()
  }

  /** Re-resolve tier + caps from current state and publish (DOM + subscribers). */
  private resolve(): void {
    this.tier = chooseTier(this.input)
    this.caps = yieldedCaps(this.tier, this.refreshHz, this.localModelGenerating)
    applyTier(this.tier)
    this.stampCaps()
    for (const l of [...this.listeners]) l()
  }

  /** Reflect the effective caps as CSS custom properties + data attributes on <html>. */
  private stampCaps(): void {
    if (typeof document === 'undefined') return
    const el = document.documentElement
    el.style.setProperty('--core-fps-cap', String(this.caps.coreFpsCap))
    el.style.setProperty('--live-stream-fps', String(this.caps.liveStreamFps))
    el.dataset.wakeRipple = this.caps.wakeRipple
    el.dataset.yielding = this.caps.yielding ? 'true' : 'false'
  }

  /**
   * Feed one frame duration (ms) observed at `atMs`. Forwards to the monitor while an
   * animation is active; a downgrade raises `monitorDowngrades` and re-resolves the tier.
   */
  onFrame(durationMs: number, atMs: number): void {
    const evt = this.monitor.sample(durationMs, atMs)
    if (evt) {
      this.input = { ...this.input, monitorDowngrades: evt.count }
      this.resolve()
    }
  }

  /** Turn frame sampling on/off (the sampler runs only while an animation is active, §7.6). */
  setAnimating(on: boolean): void {
    this.monitor.setAnimating(on)
  }

  /** Whether a local model is generating on the same GPU — flips yield-to-inference caps (§7.6). */
  setLocalModelGenerating(on: boolean): void {
    if (on === this.localModelGenerating) return
    this.localModelGenerating = on
    this.resolve()
  }

  setMode(mode: RenderingMode): void {
    if (mode === this.input.mode) return
    this.input = { ...this.input, mode }
    this.resolve()
  }

  setPower(p: PowerState): void {
    this.input = {
      ...this.input,
      onBattery: p.onBattery,
      batteryLevel: p.batteryLevel,
      ...(p.balancedOnBattery !== undefined ? { balancedOnBattery: p.balancedOnBattery } : {}),
    }
    this.resolve()
  }

  setGpuReport(report: GpuReport): void {
    this.input = {
      ...this.input,
      gpuCompositing: report.gpuCompositing,
      webgl2: report.webgl2,
      softwareRenderer: report.softwareRenderer,
    }
    this.resolve()
  }

  /** Record a GPU process crash; two within a session forces Tier C (§7.4). */
  setGpuCrashes(n: number): void {
    if (n === this.input.gpuCrashes) return
    this.input = { ...this.input, gpuCrashes: Math.max(0, n) }
    this.resolve()
  }

  setRefreshHz(hz: number): void {
    if (hz <= 0 || hz === this.refreshHz) return
    this.refreshHz = hz
    this.monitor.setRefreshHz(hz)
    this.resolve()
  }

  getTier(): Tier {
    return this.tier
  }

  getCaps(): FrameCaps {
    return this.caps
  }

  get downgradeCount(): number {
    return this.monitor.downgradeCount
  }

  /** Subscribe to tier/caps changes; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Clear all state (session end / tests). Does not un-stamp the DOM. */
  reset(): void {
    this.monitor.reset()
    this.input = { ...this.input, monitorDowngrades: 0, gpuCrashes: 0 }
    this.localModelGenerating = false
    this.resolve()
  }
}
