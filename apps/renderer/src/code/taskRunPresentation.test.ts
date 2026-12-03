import type { CodeTaskRun } from '@openassist/shared-contracts'
import { describe, expect, it } from 'vitest'
import { en } from '../locales/en'
import { hi } from '../locales/hi'
import { taskRunReason } from './taskRunPresentation'

const run: CodeTaskRun = { id: 'run', taskId: 'task', label: 'task', state: 'failed', startedAt: 1, durationMs: 100, exitCode: null }
describe('task outcome presentation', () => {
  it.each(['spawn-error', 'timeout', 'readiness-timeout', 'readiness-error', 'cancelled', 'stopped', 'shutdown'] as const)('localizes %s without relying on a fake successful exit', (reason) => {
    expect(taskRunReason({ ...run, reason }, en)).toBeTruthy()
    expect(taskRunReason({ ...run, reason }, hi)).not.toBe(taskRunReason({ ...run, reason }, en))
  })
  it('names the missing toolchain when the pre-flight PATH check refused the spawn', () => {
    expect(taskRunReason({ ...run, reason: 'spawn-error', missingTool: 'cargo' }, en)).toBe('cargo was not found on PATH')
    expect(taskRunReason({ ...run, reason: 'spawn-error', missingTool: 'adb' }, hi)).toBe('adb PATH पर नहीं मिला')
    // An older producer without the field keeps the generic copy.
    expect(taskRunReason({ ...run, reason: 'spawn-error' }, en)).toBe(en.codeTaskSpawnError)
  })

  it('uses ordinary state/exit code for old producers and normal exits', () => {
    expect(taskRunReason(run, en)).toBeNull()
    expect(taskRunReason({ ...run, reason: 'exit' }, en)).toBeNull()
  })
})
