import { describe, expect, it } from 'vitest'
import { EngineeringRun } from './code-engineering-run'

const state = { plan: [], patchIds: ['one'], repairAttemptsUsed: 0 }
it('restores failure fingerprints only for the interrupted session and keeps them out of model context', () => {
  let saved: unknown
  const settings = {
    get: (_:string, schema:{parse:(value:unknown)=>unknown}) => schema.parse(saved),
    set: (_:string,value:unknown) => { saved = value }
  } as unknown as ConstructorParameters<typeof EngineeringRun>[1]
  const id = 'edd95e10-e754-4f65-9590-175be8bed706'
  const previous = new EngineeringRun(true,settings,'local','session',id)
  const scope = 'a'.repeat(64)
  const digest = 'b'.repeat(64)
  previous.snapshot({...state,patchIds:[],verifyFailures:new Map([[scope,new Set([digest])]])})
  const current = new EngineeringRun(true,settings,'local','session','next')
  const turn = {...state,verifyFailures:new Map<string,Set<string>>()}
  expect(current.restore('unrelated',turn)).toBeUndefined()
  expect(turn.verifyFailures.size).toBe(0)
  expect(JSON.stringify(current.restore(id,turn))).not.toContain(digest)
  expect(turn.verifyFailures.get(scope)?.has(digest)).toBe(true)
})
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
  it('keeps completed checks visible before skipped stages in a large project', () => {
    const run = setup()
    for (const pkg of ['app','server','ui','api','docs']) {
      pass(run, pkg)
      for (const stage of ['lint','typecheck']) run.recordCheck(pkg, stage, 'skipped')
    }
    const summary = run.report(state,['applied'],2)
    expect(summary).toContain('app · test — passed')
    expect(summary).toContain('docs · build — passed')
    expect(summary).toContain('4 additional check results omitted')
  })

  it('does not reuse stale builds after checks disappear or a verification stops', () => {
    const run = setup()
    pass(run, 'app')
    pass(run, 'server')
    run.recordCheck('app', 'verification', 'no runnable checks')
    expect(run.report(state, ['applied'], 2)).toContain('app needs a passing build and test')
    run.recordCheck('app', 'test', 'passed')
    expect(run.report(state, ['applied'], 2)).toContain('app needs a passing build')
    pass(run, 'app')
    expect(run.report(state, ['applied'], 2)).toContain('Local build and test passed for 2 affected')
    expect(run.checks).toHaveLength(4)
  })

  it('keeps separate receipts when long project labels share the same prefix', () => {
    const run = setup()
    pass(run, 'x'.repeat(240) + '/a')
    pass(run, 'x'.repeat(240) + '/b')
    expect(run.checks).toHaveLength(4)
  })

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
