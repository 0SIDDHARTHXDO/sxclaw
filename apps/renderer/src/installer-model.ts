/**
 * Pure logic behind the unified installer popup: real download speed is measured
 * between two polls of the SAME job (byte delta over elapsed time), remaining
 * bytes and ETA derive from the total — and where the total is unknown the UI
 * says so instead of inventing a percentage. No DOM here; unit-tested.
 */
import type { EnvInstallJob } from '@openassist/shared-contracts'

export interface InstallerRow {
  readonly id: string
  readonly target: string
  readonly state: EnvInstallJob['state']
  readonly bytes: number
  readonly totalBytes: number | null
  /** Measured over the poll interval; null until two polls exist. */
  readonly bytesPerSecond: number | null
  readonly remainingBytes: number | null
  /** Remaining / measured speed, in seconds; null when either side is unknown. */
  readonly etaSeconds: number | null
  readonly errorCode: string | null
  readonly errorMessage: string | null
}

export type InstallerSample = Pick<EnvInstallJob, 'id' | 'target' | 'state' | 'bytes' | 'totalBytes' | 'errorCode'> & { readonly error: { readonly message: string } | null }

const ACTIVE_STATES: ReadonlySet<EnvInstallJob['state']> = new Set(['planned', 'awaitingConsent', 'downloading', 'verifying', 'extracting', 'registering', 'probing'])

export const isInstallActive = (job: Pick<InstallerSample, 'state'>): boolean => ACTIVE_STATES.has(job.state)

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 'B'
  for (const next of units) {
    if (value < 1024) break
    value /= 1024
    unit = next
  }
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${unit}`
}

export const formatDuration = (seconds: number | null): string => {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '—'
  const total = Math.round(seconds)
  if (total < 60) return `${total}s`
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  if (minutes < 60) return `${minutes}m ${String(rest).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

/** Builds rows for the popup from two consecutive polls of the same jobs. */
export function buildInstallerRows(now: readonly InstallerSample[], previous: ReadonlyMap<string, { bytes: number; at: number }>, at: number): readonly InstallerRow[] {
  return now.map((job) => {
    const before = previous.get(job.id)
    const bytesPerSecond = before !== undefined && at > before.at
      ? Math.max(0, (job.bytes - before.bytes) / ((at - before.at) / 1000))
      : null
    const remainingBytes = job.totalBytes === null ? null : Math.max(0, job.totalBytes - job.bytes)
    const etaSeconds = remainingBytes !== null && bytesPerSecond !== null && bytesPerSecond > 0
      ? remainingBytes / bytesPerSecond
      : null
    return {
      id: job.id,
      target: job.target,
      state: job.state,
      bytes: job.bytes,
      totalBytes: job.totalBytes,
      bytesPerSecond,
      remainingBytes,
      etaSeconds,
      errorCode: job.errorCode,
      errorMessage: job.error?.message ?? null
    }
  })
}

/** The sample map handed to the next poll's buildInstallerRows call. */
export function rememberSamples(now: readonly InstallerSample[], at: number): ReadonlyMap<string, { bytes: number; at: number }> {
  return new Map(now.filter(isInstallActive).map((job) => [job.id, { bytes: job.bytes, at }]))
}
