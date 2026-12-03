import { describe, expect, it, vi } from 'vitest'
import type { TestSuite } from '@openassist/environment'
import type { BuildRunnerResult } from './build-scheduler'
import { TestRunService, planTestRun } from './test-orchestrator'

const suite = (id: string, root = id, taskId: string | null = id): TestSuite => ({
  id,
  label: `suite ${id}`,
  projectKind: 'node',
  root,
  taskId,
  commandPreview: taskId === null ? null : `run ${id}`,
  files: ['test.js'],
  note: taskId === null ? 'no-test-task' : null
})

const refs = (map: Record<string, string[]>): Array<{ root: string; references: string[] }> =>
  Object.entries(map).map(([root, references]) => ({ root, references }))

const memoryStore = () => {
  const values = new Map<string, unknown>()
  return { store: { get: (key: string) => values.get(key), set: (key: string, value: unknown) => { values.set(key, value) } }, values }
}

const makeService = (
  runTask: (taskId: string, signal: AbortSignal, onOutput?: (chunk: string) => void) => Promise<BuildRunnerResult>,
  options: { concurrency?: number; redactOutput?: (output: string) => string } = {}
) => {
  const { store } = memoryStore()
  const service = new TestRunService({ runTask: vi.fn(runTask), store, workspacePath: () => 'ws', concurrency: 2, ...options })
  return { service, store }
}

const passed = (output = 'ok'): BuildRunnerResult => ({ state: 'passed', exitCode: 0, output })

describe('test run-all plan', () => {
  it('selects executable suites, marks unsupported/skipped and maps references', () => {
    const suites = [suite('a'), suite('b'), suite('docs', 'docs', null)]
    const plan = planTestRun(suites, refs({ b: ['a'], a: [] }), null)
    expect(plan.nodes.map((node) => [node.id, node.dependencies])).toEqual([['a', []], ['b', ['a']]])
    expect(plan.unsupported.map((entry) => entry.id)).toEqual(['docs'])
    const selected = planTestRun(suites, [], ['b'])
    expect(selected.nodes.map((node) => node.id)).toEqual(['b'])
    expect(selected.skipped.map((entry) => entry.id)).toEqual(['a'])
  })

  it('expresses a referenced project without a suite as a blocking dependency', () => {
    const plan = planTestRun([suite('app', 'app')], refs({ app: ['core'] }), null)
    expect(plan.nodes[0]?.dependencies).toEqual(['project:core'])
  })
})

describe('TestRunService', () => {
  it('runs independent suites and reports real exit codes/durations', async () => {
    const { service } = makeService(async (taskId) => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      return passed(`${taskId} ran`)
    })
    const run = await service.start([suite('a'), suite('b')], [], null)
    expect(run.state).toBe('passed')
    expect(run.suites.filter((entry) => entry.state === 'passed')).toHaveLength(2)
    expect(run.suites[0]).toMatchObject({ exitCode: 0 })
    expect(run.suites[0]?.durationMs).toBeGreaterThanOrEqual(0)
    expect(run.suites[0]?.output).toContain('a ran')
  })

  it('keeps an independent suite passing when another fails', async () => {
    const { service } = makeService(async (taskId) => taskId === 'a' ? { state: 'failed', exitCode: 2, output: 'FAILED' } : passed())
    const run = await service.start([suite('a'), suite('b')], [], null)
    expect(run.state).toBe('failed')
    expect(run.suites.find((entry) => entry.id === 'a')).toMatchObject({ state: 'failed', exitCode: 2 })
    expect(run.suites.find((entry) => entry.id === 'b')?.state).toBe('passed')
  })

  it('blocks a dependent suite when its prerequisite fails', async () => {
    const { service } = makeService(async (taskId) => taskId === 'a' ? { state: 'failed', exitCode: 1, output: '' } : passed())
    const run = await service.start([suite('a'), suite('b')], refs({ b: ['a'] }), null)
    const b = run.suites.find((entry) => entry.id === 'b')
    expect(b?.state).toBe('blocked')
    expect(b?.error).toContain('dependency')
    expect(b?.durationMs).toBeNull()
  })

  it('refuses a duplicate run while active and still cancels cleanly', async () => {
    const { service } = makeService(async (_taskId, signal) => {
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
      return { state: 'stopped', exitCode: null, output: '' }
    })
    const first = service.start([suite('a')], [], null)
    await vi.waitFor(() => { expect(service.state()?.state).toBe('running') })
    await expect(service.start([suite('a')], [], null)).rejects.toThrow(/already active/u)
    service.cancel()
    const run = await first
    expect(run.state).toBe('cancelled')
  })

  it('cancels every owned suite and reports them cancelled', async () => {
    const aborted = new Set<string>()
    const { service } = makeService(async (taskId, signal) => {
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => { aborted.add(taskId); resolve() }))
      return { state: 'stopped', exitCode: null, output: 'partial' }
    })
    const pending = service.start([suite('a'), suite('b')], [], null)
    await vi.waitFor(() => { expect(service.state()?.suites.filter((entry) => entry.state === 'running')).toHaveLength(2) })
    service.cancel()
    const run = await pending
    expect(run.state).toBe('cancelled')
    expect([...aborted].sort()).toEqual(['a', 'b'])
    expect(run.suites.every((entry) => entry.state === 'cancelled')).toBe(true)
  })

  it('handles a completion/cancellation race without duplicating or hanging', async () => {
    const { service } = makeService(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      return passed()
    })
    const pending = service.start([suite('a')], [], null)
    service.cancel()
    const run = await pending
    expect(['passed', 'cancelled']).toContain(run.state)
    expect(run.suites).toHaveLength(1)
    expect(['passed', 'cancelled']).toContain(run.suites[0]?.state)
    expect(service.state()).not.toBeNull()
  })

  it('marks a suite with no runner unsupported and never runs it', async () => {
    const runner = vi.fn(async () => passed())
    const { service } = makeService(runner)
    const run = await service.start([suite('a'), suite('none', 'none', null)], [], null)
    expect(run.state).toBe('passed')
    expect(run.suites.find((entry) => entry.id === 'none')?.state).toBe('unsupported')
    expect(runner).toHaveBeenCalledTimes(1)
  })

  it('treats an empty executable plan as failed, never a pass', async () => {
    const { service } = makeService(async () => passed())
    const run = await service.start([suite('none', 'none', null)], [], null)
    expect(run.state).toBe('failed')
    expect(run.selected).toBe(0)
    expect(run.error).toBeTruthy()
  })

  it('rejects an invalid plan before launching anything', async () => {
    const runner = vi.fn(async () => passed())
    const { service } = makeService(runner)
    const duplicate = suite('a')
    await expect(service.start([duplicate, { ...duplicate }], [], null)).rejects.toBeTruthy()
    expect(runner).not.toHaveBeenCalled()
  })

  it('redacts captured output before state and history', async () => {
    const { service } = makeService(async () => passed('token=super-secret-value'), {
      redactOutput: (output) => output.split('super-secret-value').join('[redacted]')
    })
    const run = await service.start([suite('a')], [], null)
    expect(run.suites[0]?.output).toBe('token=[redacted]')
    expect(JSON.stringify(service.history())).not.toContain('super-secret-value')
  })

  it('parses counts when the output is machine-shaped and leaves them unknown otherwise', async () => {
    const { service } = makeService(async (taskId) => passed(taskId === 'a' ? 'ok 1 - one\nnot ok 2 - two\n1..2' : 'done'))
    const run = await service.start([suite('a'), suite('b')], [], null)
    const a = run.suites.find((entry) => entry.id === 'a')
    const b = run.suites.find((entry) => entry.id === 'b')
    expect(a).toMatchObject({ passed: 1, failed: 1, skipped: 0 })
    expect(b).toMatchObject({ passed: null, failed: null, skipped: null })
  })
})

describe('TestRunService live streaming and per-suite cancellation', () => {
  it('emits live output and progress before the suite completes', async () => {
    const { service } = makeService(async (_taskId, _signal, onOutput) => {
      onOutput?.('ok 1 - live test\n')
      await new Promise((resolve) => setTimeout(resolve, 250))
      return passed('ok 1 - live test\n')
    })
    const pending = service.start([suite('a')], [], null)
    await vi.waitFor(() => {
      const current = service.state()
      expect(current?.suites[0]?.state).toBe('running')
      expect(current?.suites[0]?.output).toContain('live test')
      expect(current?.suites[0]?.passed).toBe(1)
    }, { timeout: 2_000 })
    const run = await pending
    expect(run.state).toBe('passed')
    expect(run.suites[0]?.output).toBe('ok 1 - live test\n')
  })

  it('keeps a live chunk visible when a later scheduler update carries an older node snapshot', async () => {
    const { service } = makeService(async (taskId, _signal, onOutput) => {
      onOutput?.(`${taskId}-live\n`)
      await new Promise((resolve) => setTimeout(resolve, taskId === 'a' ? 120 : 600))
      return passed()
    }, { concurrency: 2 })
    const pending = service.start([suite('a'), suite('b')], [], null)
    // The fast suite's completion triggers a scheduler update while the slow
    // suite is still running; its already-streamed chunk must not disappear.
    await vi.waitFor(() => {
      const current = service.state()
      expect(current?.suites.find((entry) => entry.id === 'a')?.state).toBe('passed')
      expect(current?.suites.find((entry) => entry.id === 'b')?.output).toContain('b-live')
    }, { timeout: 2_000 })
    const run = await pending
    expect(run.state).toBe('passed')
    expect(run.suites.find((entry) => entry.id === 'b')?.state).toBe('passed')
  })

  it('cancels ONE suite while the other completes and is never reported passed', async () => {
    const gate: { release: (() => void) | null } = { release: null }
    const { service } = makeService(async (taskId, signal) => {
      if (taskId === 'a') {
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
        return { state: 'stopped', exitCode: null, output: '' }
      }
      await new Promise<void>((resolve) => { gate.release = resolve })
      return passed()
    }, { concurrency: 2 })
    const pending = service.start([suite('a'), suite('b')], [], null)
    await vi.waitFor(() => {
      expect(service.state()?.suites.filter((entry) => entry.state === 'running')).toHaveLength(2)
    })
    expect(service.cancelSuite('a')).toBe(true)
    // Duplicate cancellation of the same suite is refused.
    expect(service.cancelSuite('a')).toBe(false)
    gate.release?.()
    const run = await pending
    const a = run.suites.find((entry) => entry.id === 'a')
    const b = run.suites.find((entry) => entry.id === 'b')
    expect(a?.state).toBe('cancelled')
    expect(b?.state).toBe('passed')
    expect(run.state).toBe('cancelled')
  })
})

describe('TestRunService per-run task budget', () => {
  interface BudgetLog {
    limits: number[]
    releases: number
    used: string[]
  }

  const serviceWithBudget = (
    runInBudget: (taskId: string, signal: AbortSignal) => Promise<BuildRunnerResult>,
    log: BudgetLog = { limits: [], releases: 0, used: [] }
  ) => {
    const baseRunner = vi.fn(async () => passed('base'))
    const { store } = memoryStore()
    const service = new TestRunService({
      runTask: baseRunner,
      acquireBudget: (limit) => {
        log.limits.push(limit)
        return {
          maxConcurrentTasks: limit,
          runTask: async (taskId, signal) => {
            log.used.push(taskId)
            return await runInBudget(taskId, signal)
          },
          release: () => { log.releases += 1 }
        }
      },
      store,
      workspacePath: () => 'ws'
    })
    return { service, baseRunner, log }
  }

  it('acquires the clamped limit, runs suites through it and releases after success', async () => {
    const { service, baseRunner, log } = serviceWithBudget(async (taskId) => passed(`${taskId} leased`))
    const run = await service.start([suite('a'), suite('b')], [], null, 99)
    expect(log.limits).toEqual([4])
    expect(run.concurrency).toBe(4)
    expect(log.used).toEqual(['a', 'b'])
    expect(baseRunner).not.toHaveBeenCalled()
    expect(run.suites.every((entry) => entry.output.includes('leased'))).toBe(true)
    // Released before start() resolved: the previous budget applies the instant the
    // caller sees the finished run.
    expect(log.releases).toBe(1)
  })

  it('clamps a policy of 0 to 1', async () => {
    const { service, log } = serviceWithBudget(async () => passed())
    const run = await service.start([suite('a')], [], null, 0)
    expect(log.limits).toEqual([1])
    expect(run.concurrency).toBe(1)
  })

  it('releases after a failed suite without changing the verdict', async () => {
    const { service, log } = serviceWithBudget(async () => ({ state: 'failed', exitCode: 2, output: 'boom' }))
    const run = await service.start([suite('a')], [], null, 2)
    expect(run.state).toBe('failed')
    expect(log.releases).toBe(1)
  })

  it('releases after cancellation', async () => {
    const { service, log } = serviceWithBudget(async (_taskId, signal) => {
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
      return { state: 'stopped', exitCode: null, output: '' }
    })
    const pending = service.start([suite('a')], [], null, 3)
    await vi.waitFor(() => { expect(service.state()?.state).toBe('running') })
    service.cancel()
    const run = await pending
    expect(run.state).toBe('cancelled')
    expect(log.releases).toBe(1)
  })

  it('releases when the scheduler refuses the plan (exception path)', async () => {
    const { service, log } = serviceWithBudget(async () => passed())
    const duplicate = suite('a')
    await expect(service.start([duplicate, { ...duplicate }], [], null, 2)).rejects.toBeTruthy()
    expect(log.used).toEqual([])
    expect(log.releases).toBe(1)
  })

  it('never acquires a budget for a plan with nothing executable', async () => {
    const { service, log } = serviceWithBudget(async () => passed())
    const run = await service.start([suite('none', 'none', null)], [], null, 2)
    expect(run.state).toBe('failed')
    expect(log.limits).toEqual([])
    expect(log.releases).toBe(0)
  })

  it('refuses a second run without acquiring a second budget', async () => {
    const gate: { release: (() => void) | null } = { release: null }
    const { service, log } = serviceWithBudget(async () => {
      await new Promise<void>((resolve) => { gate.release = resolve })
      return passed()
    })
    const pending = service.start([suite('a')], [], null, 2)
    await vi.waitFor(() => { expect(service.state()?.state).toBe('running') })
    await expect(service.start([suite('b')], [], null, 2)).rejects.toThrow(/already active/u)
    expect(log.limits).toEqual([2])
    gate.release?.()
    await pending
    expect(log.releases).toBe(1)
  })
})

describe('TestRunService bounded parallel execution', () => {
  it('runs at most the configured limit and starts queued suites when capacity frees', async () => {
    let active = 0
    let maxActive = 0
    const starts: string[] = []
    const gates = new Map<string, () => void>()
    const { service } = makeService(async (taskId, _signal) => {
      starts.push(taskId)
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise<void>((resolve) => gates.set(taskId, resolve))
      active -= 1
      return passed()
    })
    const pending = service.start([suite('a'), suite('b'), suite('c')], [], null, 2)
    await vi.waitFor(() => { expect(starts).toEqual(['a', 'b']) })
    expect(maxActive).toBe(2)
    expect(service.state()?.concurrency).toBe(2)
    gates.get('a')?.()
    await vi.waitFor(() => { expect(starts).toEqual(['a', 'b', 'c']) })
    gates.get('b')?.()
    gates.get('c')?.()
    const run = await pending
    expect(run.state).toBe('passed')
    expect(maxActive).toBe(2)
  })

  it('honours a sequential policy of 1', async () => {
    let active = 0
    let maxActive = 0
    const { service } = makeService(async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setTimeout(resolve, 10))
      active -= 1
      return passed()
    })
    const run = await service.start([suite('a'), suite('b')], [], null, 1)
    expect(run.concurrency).toBe(1)
    expect(maxActive).toBe(1)
    expect(run.suites.every((entry) => entry.state === 'passed')).toBe(true)
  })

  it('cancel-all prevents queued suites from starting', async () => {
    const started: string[] = []
    const { service } = makeService(async (taskId, signal) => {
      started.push(taskId)
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
      return { state: 'stopped', exitCode: null, output: '' }
    })
    const pending = service.start([suite('a'), suite('b')], [], null, 1)
    await vi.waitFor(() => { expect(service.state()?.state).toBe('running') })
    service.cancel()
    const run = await pending
    expect(started).toEqual(['a'])
    expect(run.state).toBe('cancelled')
    expect(run.suites.find((entry) => entry.id === 'b')?.state).toBe('cancelled')
  })
})
