import { describe, expect, it } from 'vitest'
import {
  AGENT_STATUS_PRIORITY,
  agentStatusAriaLabel,
  agentStatusDetail,
  agentStatusDisplay,
  agentStatusStateWord,
  agentStatusSummary,
  mostUrgentCoreState,
  mostUrgentRun,
  type AgentRun,
} from './agentStatusModel'

const run = (id: string, over: Partial<AgentRun> = {}): AgentRun => ({
  id,
  state: 'idle',
  title: `Task ${id}`,
  ...over,
})

describe('priority', () => {
  it('orders waiting, error, executing, thinking, ready, idle', () => {
    expect(AGENT_STATUS_PRIORITY).toEqual(['waiting', 'error', 'executing', 'thinking', 'ready', 'idle'])
  })
  it('picks the most urgent live run', () => {
    const runs = [run('a', { state: 'executing' }), run('b', { state: 'waiting' }), run('c', { state: 'thinking' })]
    expect(mostUrgentRun(runs)?.id).toBe('b')
    expect(mostUrgentCoreState(runs)).toBe('waiting')
  })
  it('demotes an acknowledged error below a live run', () => {
    const runs = [run('e', { state: 'error', errorAcknowledged: true }), run('x', { state: 'thinking' })]
    expect(mostUrgentRun(runs)?.id).toBe('x')
  })
  it('keeps an unacknowledged error above executing', () => {
    const runs = [run('e', { state: 'error' }), run('x', { state: 'executing' })]
    expect(mostUrgentRun(runs)?.id).toBe('e')
  })
  it('returns null and idle for no runs', () => {
    expect(mostUrgentRun([])).toBeNull()
    expect(mostUrgentCoreState([])).toBe('idle')
  })
})

describe('text', () => {
  it('maps states to words', () => {
    expect(agentStatusStateWord('waiting')).toBe('Needs you')
    expect(agentStatusStateWord('executing')).toBe('Running')
    expect(agentStatusStateWord('thinking')).toBe('Thinking')
    expect(agentStatusStateWord('idle')).toBe('Idle')
  })
  it('derives "step N of M" for executing without explicit detail', () => {
    expect(agentStatusDetail(run('a', { state: 'executing', step: 2, totalSteps: 5 }))).toBe('step 2 of 5')
  })
  it('prefers an explicit detail', () => {
    expect(agentStatusDetail(run('a', { state: 'waiting', detail: 'approve sending email' }))).toBe(
      'approve sending email',
    )
  })
  it('returns null detail for a bare state', () => {
    expect(agentStatusDetail(run('a', { state: 'thinking' }))).toBeNull()
  })
})

describe('summary', () => {
  it('is null for zero or one live run', () => {
    expect(agentStatusSummary([])).toBeNull()
    expect(agentStatusSummary([run('a', { state: 'executing' })])).toBeNull()
  })
  it('counts running and needs-you across live runs', () => {
    const runs = [
      run('a', { state: 'executing' }),
      run('b', { state: 'thinking' }),
      run('c', { state: 'waiting' }),
    ]
    expect(agentStatusSummary(runs)).toBe('2 running, 1 needs you')
  })
  it('ignores idle and acknowledged-error runs', () => {
    const runs = [
      run('a', { state: 'executing' }),
      run('b', { state: 'idle' }),
      run('c', { state: 'error', errorAcknowledged: true }),
    ]
    expect(agentStatusSummary(runs)).toBeNull()
  })
})

describe('display + aria', () => {
  it('names the most urgent run for the button', () => {
    const runs = [run('a', { state: 'waiting', detail: 'approve sending email' })]
    expect(agentStatusAriaLabel(runs)).toBe('Agent status: needs you, approve sending email. Open task.')
  })
  it('bundles core/word/detail/summary', () => {
    const runs = [run('a', { state: 'executing', step: 2, totalSteps: 5 }), run('b', { state: 'waiting' })]
    const d = agentStatusDisplay(runs)
    expect(d.core).toBe('waiting')
    expect(d.word).toBe('Needs you')
    expect(d.summary).toBe('1 running, 1 needs you')
  })
})
