import { describe, expect, it } from 'vitest'
import type { EnvInstallJob } from '@openassist/shared-contracts'
import { buildInstallerRows, formatBytes, formatDuration, isInstallActive, rememberSamples } from './installer-model'

const job = (patch: Partial<EnvInstallJob> = {}): EnvInstallJob => ({
  id: 'job-1', kind: 'runtime', target: 'Node.js 24.22.1', state: 'downloading', bytes: 500, totalBytes: 1000,
  errorCode: null, error: null, ...patch
} as EnvInstallJob)

describe('installer model', () => {
  it('measures real speed across polls and derives remaining + ETA', () => {
    const first = buildInstallerRows([job()], new Map(), 1_000)
    expect(first[0]?.bytesPerSecond).toBeNull()
    expect(first[0]?.remainingBytes).toBe(500)
    const samples = rememberSamples([job()], 1_000)
    const second = buildInstallerRows([job({ bytes: 1500 })], samples, 3_000)
    expect(second[0]?.bytesPerSecond).toBe(500) // 1000 bytes over 2s
    expect(second[0]?.remainingBytes).toBe(0) // clamped: the download over-delivered
    expect(second[0]?.etaSeconds).toBe(0) // nothing left: zero seconds, not unknown
  })

  it('computes ETA from remaining bytes over measured speed', () => {
    const samples = rememberSamples([job()], 0)
    const rows = buildInstallerRows([job({ bytes: 1000, totalBytes: 4000 })], samples, 2_000)
    expect(rows[0]?.bytesPerSecond).toBe(250) // 500 bytes over 2s
    expect(rows[0]?.remainingBytes).toBe(3000)
    expect(rows[0]?.etaSeconds).toBe(12)
  })

  it('stays honest when the total is unknown: no invented percentage or ETA', () => {
    const rows = buildInstallerRows([job({ totalBytes: null })], rememberSamples([job({ totalBytes: null })], 0), 2_000)
    expect(rows[0]?.remainingBytes).toBeNull()
    expect(rows[0]?.etaSeconds).toBeNull()
  })

  it('formats bytes and durations the way a person reads them', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.00 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.00 MB')
    expect(formatBytes(3.5 * 1024 ** 3)).toBe('3.50 GB')
    expect(formatDuration(45)).toBe('45s')
    expect(formatDuration(125)).toBe('2m 05s')
    expect(formatDuration(3 * 3600 + 120)).toBe('3h 02m')
    expect(formatDuration(null)).toBe('—')
  })

  it('tracks which jobs are still active and forgets finished ones', () => {
    expect(isInstallActive(job())).toBe(true)
    expect(isInstallActive(job({ state: 'ready' }))).toBe(false)
    expect(isInstallActive(job({ state: 'failed' }))).toBe(false)
    const samples = rememberSamples([job(), job({ id: 'done', state: 'ready' })], 5)
    expect(samples.has('job-1')).toBe(true)
    expect(samples.has('done')).toBe(false)
  })

  it('carries the typed failure into the row', () => {
    const rows = buildInstallerRows([job({ state: 'failed', errorCode: 'E-INTEGRITY', error: { code: 'E-INTEGRITY', message: 'checksum mismatch' } })], new Map(), 0)
    expect(rows[0]).toMatchObject({ errorCode: 'E-INTEGRITY', errorMessage: 'checksum mismatch' })
  })
})
