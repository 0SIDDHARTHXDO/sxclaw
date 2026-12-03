/**
 * First-run setup model (shipping UX; driven entirely by the REAL `setup` install job).
 *
 * The installer ships a runtime and the app hydrates it on first launch. This module
 * turns the persisted job into the four user-facing steps the installer promises —
 * Preparing SXCLAW / Installing required runtime / Verifying runtime / Finalizing
 * environment — plus honest byte progress. It never invents a percentage and never
 * reports a step done before the job's persisted state proves it (ER6/E26.2).
 */

import type { EnvInstallJob } from '@openassist/shared-contracts'

export type SetupStepId = 'preparing' | 'runtime' | 'verify' | 'finalize'
export type SetupStepState = 'pending' | 'active' | 'done' | 'failed'

export interface SetupStep {
  readonly id: SetupStepId
  readonly state: SetupStepState
}

export interface SetupProgress {
  readonly job: EnvInstallJob
  readonly phase: 'running' | 'complete' | 'failed'
  /** Which step failed; null while running or complete. */
  readonly failedStep: SetupStepId | null
  readonly steps: readonly SetupStep[]
  /** Real download bytes; null until the runtime step has begun. */
  readonly bytes: { readonly done: number; readonly total: number | null } | null
}

/** The newest setup-triggered job, or null when this launch has none. */
export const newestSetupJob = (jobs: readonly EnvInstallJob[]): EnvInstallJob | null => {
  let newest: EnvInstallJob | null = null
  for (const job of jobs) {
    if (job.trigger !== 'setup') continue
    if (newest === null || job.startedAt > newest.startedAt) newest = job
  }
  return newest
}

const STEPS: readonly SetupStepId[] = ['preparing', 'runtime', 'verify', 'finalize']

const stepsWithActive = (activeIndex: number): SetupStep[] =>
  STEPS.map((id, index) => ({
    id,
    state: index < activeIndex ? 'done' : index === activeIndex ? 'active' : 'pending'
  }))

const stepsComplete = (): SetupStep[] => STEPS.map((id) => ({ id, state: 'done' }))

/**
 * Map the persisted job state onto the four installer steps. `failedStep` uses the
 * job's own failure class: a probe failure is a verification failure, everything
 * else (network/integrity/space/installer/interrupted) happened while installing.
 */
export const setupProgress = (job: EnvInstallJob): SetupProgress => {
  switch (job.state) {
    case 'planned':
    case 'awaitingConsent':
      return { job, phase: 'running', failedStep: null, steps: stepsWithActive(0), bytes: null }
    case 'downloading':
    case 'verifying':
    case 'extracting':
    case 'registering':
      return {
        job,
        phase: 'running',
        failedStep: null,
        steps: stepsWithActive(1),
        bytes: { done: job.bytes, total: job.totalBytes }
      }
    case 'probing':
      return {
        job,
        phase: 'running',
        failedStep: null,
        steps: stepsWithActive(2),
        bytes: { done: job.bytes, total: job.totalBytes }
      }
    case 'ready':
      return { job, phase: 'complete', failedStep: null, steps: stepsComplete(), bytes: null }
    case 'failed':
    case 'cancelled':
    case 'denied': {
      const failedStep: SetupStepId = job.failureClass === 'probe' ? 'verify' : 'runtime'
      const failedIndex = STEPS.indexOf(failedStep)
      return {
        job,
        phase: 'failed',
        failedStep,
        steps: STEPS.map((id, index) => ({
          id,
          state: index < failedIndex ? 'done' : index === failedIndex ? 'failed' : 'pending'
        })),
        bytes: { done: job.bytes, total: job.totalBytes }
      }
    }
  }
}
