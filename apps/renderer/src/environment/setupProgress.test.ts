import { describe, expect, it } from 'vitest'
import type { EnvInstallJob } from '@openassist/shared-contracts'
import { newestSetupJob, setupProgress } from './setupProgress'

const job = (overrides: Partial<EnvInstallJob> = {}): EnvInstallJob => ({
  id: 'job-1',
  kind: 'runtime',
  target: 'node@24.22.1',
  state: 'downloading',
  consentDecisionId: 'decision-1',
  artifactId: null,
  toolchainId: null,
  trigger: 'setup',
  bytes: 0,
  totalBytes: 37_748_064,
  startedAt: 1_000,
  endedAt: null,
  logRef: null,
  failureClass: null,
  errorCode: null,
  error: null,
  retryOfJobId: null,
  ...overrides
})

describe('first-run setup progress', () => {
  it('maps each persisted state onto the four installer steps', () => {
    expect(setupProgress(job({ state: 'planned' })).steps.map((step) => step.state)).toEqual([
      'active',
      'pending',
      'pending',
      'pending'
    ])
    expect(setupProgress(job({ state: 'downloading' })).steps.map((step) => step.state)).toEqual([
      'done',
      'active',
      'pending',
      'pending'
    ])
    expect(setupProgress(job({ state: 'registering' })).steps.map((step) => step.state)).toEqual([
      'done',
      'active',
      'pending',
      'pending'
    ])
    expect(setupProgress(job({ state: 'probing' })).steps.map((step) => step.state)).toEqual([
      'done',
      'done',
      'active',
      'pending'
    ])
    expect(setupProgress(job({ state: 'ready' })).steps.map((step) => step.state)).toEqual([
      'done',
      'done',
      'done',
      'done'
    ])
  })

  it('reports real download bytes only once the runtime step has begun', () => {
    expect(setupProgress(job({ state: 'planned' })).bytes).toBeNull()
    expect(setupProgress(job({ state: 'downloading', bytes: 1024 })).bytes).toEqual({
      done: 1024,
      total: 37_748_064
    })
    expect(setupProgress(job({ state: 'downloading', bytes: 0, totalBytes: null })).bytes).toEqual({
      done: 0,
      total: null
    })
    expect(setupProgress(job({ state: 'ready' })).bytes).toBeNull()
  })

  it('places a failure on the stage its own failure class names', () => {
    const integrity = setupProgress(job({ state: 'failed', failureClass: 'integrity', errorCode: 'E-BUNDLED-INTEGRITY' }))
    expect(integrity.phase).toBe('failed')
    expect(integrity.failedStep).toBe('runtime')
    expect(integrity.steps.map((step) => step.state)).toEqual(['done', 'failed', 'pending', 'pending'])

    const probe = setupProgress(job({ state: 'failed', failureClass: 'probe', errorCode: 'E-INSTALL-PROBE-FAILED' }))
    expect(probe.failedStep).toBe('verify')
    expect(probe.steps.map((step) => step.state)).toEqual(['done', 'done', 'failed', 'pending'])
  })

  it('uses only setup-triggered jobs and picks the newest', () => {
    expect(newestSetupJob([])).toBeNull()
    expect(newestSetupJob([job({ id: 'user', trigger: 'user' })])).toBeNull()
    const newest = newestSetupJob([
      job({ id: 'older', startedAt: 500 }),
      job({ id: 'newer', startedAt: 2_000 }),
      job({ id: 'user', trigger: 'user', startedAt: 9_000 })
    ])
    expect(newest?.id).toBe('newer')
  })
})
