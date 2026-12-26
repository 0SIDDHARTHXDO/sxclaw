import { describe, expect, it } from 'vitest'
import { EngineeringRun } from './code-engineering-run'

const state = { plan: [], patchIds: ['one'], repairAttemptsUsed: 0 }
function setup() {
  const run = new EngineeringRun(true, {} as ConstructorParameters<typeof EngineeringRun>[1], 'local', 'session', 'current')
  run.proposed(['app/index.ts', 'server/account.ts'])
  run.applied(['app', 'server'])
  return run
}
const pass = (run: EngineeringRun, project: string) => {
  run.recordCheck(project, 'test', 'passed')
  run.recordCheck(project, 'build', 'passed')
}

describe('Multi-project engineering handoff', () => {
  it('needs separate evidence for every owner, and rejects stale receipts after a new patch', () => {
    const run = setup()
    pass(run, 'app')
    expect(run.report(state,['applied'],2)).toContain('server needs a passing build and test')
    pass(run, 'server')
    expect(run.report(state,['applied'],2)).toContain('Local build and test passed for 2 affected')
    run.proposed(['app/app.css'])
    expect([...run.applied(['app'])]).toEqual(['app','server'])
    expect(run.report(state,['applied','applied'],2)).not.toContain('Local build and test passed')
    expect(run.checks).toHaveLength(0)
  })

  it('does not mask declined, partial, interrupted or failed checks', () => {
    const run = setup()
    pass(run,'app')
    pass(run,'server')
    run.recordCheck('npm:dev', 'browser interaction', 'failed')
    expect(run.report(state,['applied'],2)).toContain('browser interaction failed')
    run.recordCheck('npm:dev', 'browser interaction', 'passed')
    expect(run.report(state,['applied'],2)).not.toContain('browser interaction failed')
    expect(run.report(state,['partially-applied'],2)).toContain('pending or reverted edits')
    expect(run.report(state,['applied'],2,true)).toContain('run interrupted')
    run.recordCheck('app', 'lint', 'not approved')
    expect(run.report(state,['applied'],2)).toContain('Review required')
  })
})
