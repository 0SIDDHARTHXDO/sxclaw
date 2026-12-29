import { describe, expect, it, vi } from 'vitest'
import { BuildScheduler, type BuildRunnerResult } from './build-scheduler'
import type { BuildPlanNode } from './build-plan'

const node = (id: string, dependencies: string[] = [], taskId: string | null = id, note: 'nothing-to-build' | null = null): BuildPlanNode => ({
  id,
  label: id,
  projectKind: 'node',
  root: id,
  taskId,
  commandPreview: taskId === null ? null : `build ${id}`,
  dependencies,
  note
})

const ok = (output = 'ok'): BuildRunnerResult => ({ state: 'passed', exitCode: 0, output })
const bad = (output = 'boom'): BuildRunnerResult => ({ state: 'failed', exitCode: 1, output })

const scheduler = (runTask: (taskId: string, signal: AbortSignal) => Promise<BuildRunnerResult>, concurrency = 2) =>
  new BuildScheduler({ runTask: vi.fn(runTask), concurrency, now: () => 1000 })

describe('BuildScheduler', () => {
  it('builds a linear dependency chain in order and records real output/exit codes', async () => {
    const order: string[] = []
    const engine = scheduler(async (taskId) => {
      order.push(taskId)
      return ok(`built ${taskId}`)
    })
    const run = await engine.start([node('c', ['b']), node('b', ['a']), node('a')], 'debug')
    expect(order).toEqual(['a', 'b', 'c'])
    expect(run.state).toBe('passed')
    expect(run.nodes.map((entry) => entry.state)).toEqual(['queued', 'queued', 'queued'].map(() => 'passed'))
    expect(run.nodes.find((entry) => entry.id === 'b')?.output).toBe('built b')
    expect(run.nodes.find((entry) => entry.id === 'b')?.exitCode).toBe(0)
    expect(engine.history()).toHaveLength(1)
  })

  it('runs independent branches concurrently and one failure does not stop another branch', async () => {
    let active = 0
    let maxActive = 0
    const engine = scheduler(async (taskId) => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setTimeout(resolve, 15))
      active -= 1
      return taskId === 'a' ? bad() : ok()
    })
    const run = await engine.start([node('a'), node('b'), node('c', ['a'])], 'debug')
    expect(maxActive).toBeGreaterThanOrEqual(2)
    expect(run.state).toBe('failed')
    expect(run.nodes.find((entry) => entry.id === 'a')?.state).toBe('failed')
    expect(run.nodes.find((entry) => entry.id === 'b')?.state).toBe('passed')
    // The dependent of the failed project is blocked, never built.
    expect(run.nodes.find((entry) => entry.id === 'c')?.state).toBe('blocked')
    expect(run.nodes.find((entry) => entry.id === 'c')?.error).toContain('did not pass')
    expect(run.nodes.find((entry) => entry.id === 'c')?.startedAt).toBeNull()
  })

  it('refuses a reference cycle without starting any task', async () => {
    const runner = vi.fn(async () => ok())
    const engine = new BuildScheduler({ runTask: runner })
    const run = await engine.start([node('a', ['b']), node('b', ['a'])], 'release')
    expect(runner).not.toHaveBeenCalled()
    expect(run.state).toBe('failed')
    expect(run.cycle).toEqual(['a', 'b'])
    expect(run.error).toContain('cycle')
    expect(run.nodes.every((entry) => entry.state === 'blocked')).toBe(true)
  })

  it('reports a missing dependency as blocked instead of inventing an order', async () => {
    const runner = vi.fn(async () => ok())
    const engine = new BuildScheduler({ runTask: runner })
    const run = await engine.start([node('a', ['ghost']), node('b', ['a'])], 'debug')
    expect(runner).not.toHaveBeenCalled()
    expect(run.state).toBe('failed')
    expect(run.nodes.find((entry) => entry.id === 'a')).toMatchObject({ state: 'blocked' })
    expect(run.nodes.find((entry) => entry.id === 'a')?.error).toContain('ghost')
    expect(run.nodes.find((entry) => entry.id === 'b')?.state).toBe('blocked')
  })

  it('passes over a project with no build step but still blocks dependents of a real failure', async () => {
    const runner = vi.fn(async (taskId: string) => (taskId === 'b' ? bad() : ok()))
    const engine = new BuildScheduler({ runTask: runner })
    const run = await engine.start([
      node('docs', [], null, 'nothing-to-build'),
      node('b', ['docs']),
      node('c', ['b'])
    ], 'debug')
    expect(run.nodes.find((entry) => entry.id === 'docs')).toMatchObject({ state: 'passed', note: 'nothing-to-build' })
    expect(run.nodes.find((entry) => entry.id === 'b')?.state).toBe('failed')
    expect(run.nodes.find((entry) => entry.id === 'c')?.state).toBe('blocked')
  })

  it('cancels queued and running work and reports a cancelled run', async () => {
    let observedAbort = false
    const engine = new BuildScheduler({
      concurrency: 1,
      runTask: async (taskId, signal) => {
        if (taskId === 'a') {
          await new Promise<void>((resolve) => {
            signal.addEventListener('abort', () => { observedAbort = true; resolve() })
          })
          return { state: 'stopped', exitCode: null, output: 'partial' }
        }
        return ok()
      }
    })
    const pending = engine.start([node('a'), node('b', ['a'])], 'debug')
    await vi.waitFor(() => { expect(engine.state()?.nodes.find((entry) => entry.id === 'a')?.state).toBe('running') })
    engine.cancel()
    const run = await pending
    expect(observedAbort).toBe(true)
    expect(run.state).toBe('cancelled')
    expect(run.nodes.find((entry) => entry.id === 'a')?.state).toBe('cancelled')
    expect(run.nodes.find((entry) => entry.id === 'b')?.state).toBe('cancelled')
    expect(run.nodes.find((entry) => entry.id === 'b')?.startedAt).toBeNull()
  })

  it('prevents a duplicate concurrent build', async () => {
    const gate: { release: (() => void) | null } = { release: null }
    const engine = new BuildScheduler({
      runTask: async () => {
        await new Promise<void>((resolve) => { gate.release = resolve })
        return ok()
      }
    })
    const first = engine.start([node('a')], 'debug')
    await vi.waitFor(() => { expect(engine.state()?.state).toBe('running') })
    await expect(engine.start([node('a')], 'debug')).rejects.toMatchObject({ code: 'E-BUILD-BUSY' })
    gate.release?.()
    await first
    expect(engine.state()?.state).toBe('passed')
  })

  it('refuses an empty plan and a duplicated node id', async () => {
    const engine = new BuildScheduler({ runTask: async () => ok() })
    await expect(engine.start([], 'debug')).rejects.toMatchObject({ code: 'E-BUILD-EMPTY' })
    await expect(engine.start([node('a'), node('a')], 'debug')).rejects.toMatchObject({ code: 'E-BUILD-INVALID' })
  })

  it('surfaces a runner throw as an honest failed node', async () => {
    const engine = new BuildScheduler({
      runTask: async () => { throw new Error('spawn failed') }
    })
    const run = await engine.start([node('a')], 'debug')
    expect(run.state).toBe('failed')
    expect(run.nodes[0]).toMatchObject({ state: 'failed', exitCode: null })
    expect(run.nodes[0]?.error).toContain('failed')
  })

  it('emits bounded performance metrics without affecting build state', async () => {
    const metrics: Array<{ taskId: string; projectKind: string; state: string; durationMs: number; cacheHit: boolean }> = []
    const engine = new BuildScheduler({
      runTask: async () => ({ ...ok(), reason: 'cache-hit' }),
      now: (() => { let value = 100; return () => value += 7 })(),
      onMetric: (metric) => metrics.push(metric)
    })
    const run = await engine.start([node('a')], 'debug')
    expect(run.state).toBe('passed')
    expect(metrics).toEqual([{ taskId: 'a', projectKind: 'node', configuration: 'debug', state: 'passed', durationMs: 7, cacheHit: true }])
  })
})

it('unlocks a reverse-ordered dependency chain of no-op projects without losing a build', async () => {
  const runner = vi.fn(async () => ok())
  const engine = scheduler(runner)
  const chain = Array.from({length: 500}, (_, i) => node(String(i), i ? [String(i-1)] : [], null, 'nothing-to-build'))
  const result = await engine.start([node('app', ['499']), ...chain.reverse()], 'debug')
  expect(result.state).toBe('passed')
  expect(runner).toHaveBeenCalledTimes(1)
  expect(engine.isBusy()).toBe(false)
})
it('does not count a cancelled task as a successful cache hit', async () => {
  const onMetric = vi.fn()
  const engine = new BuildScheduler({ onMetric, runTask: async () => ({...ok(),reason:'cache-hit'}) })
  const run = engine.start([node('a')], 'release')
  expect(engine.isBusy()).toBe(true)
  engine.cancel()
  await run
  expect(onMetric).toHaveBeenCalledWith(expect.objectContaining({configuration:'release', state:'stopped',cacheHit:false}))
})
