import { describe, expect, it } from 'vitest'
import {
  SPINE_SEGMENT_ORDER,
  SPINE_FLEX_AFTER,
  workspaceSegmentVisible,
  resourceTicks,
  runsSummary,
  modelStatusState,
  formatLatency,
  SPINE_RESOURCE_TICKS,
} from './spineModel'

describe('spine segment order (§4.4)', () => {
  it('lists the eight segments left → right with the flex after runs', () => {
    expect(SPINE_SEGMENT_ORDER).toEqual([
      'workspace', 'residency', 'model', 'computer', 'runs', 'resources', 'notifications', 'version',
    ])
    expect(SPINE_FLEX_AFTER).toBe('runs')
  })
})

describe('workspace visibility (§4.4)', () => {
  it('hides the workspace segment below 1440', () => {
    expect(workspaceSegmentVisible(2560)).toBe(true)
    expect(workspaceSegmentVisible(1440)).toBe(true)
    expect(workspaceSegmentVisible(1439)).toBe(false)
    expect(workspaceSegmentVisible(1180)).toBe(false)
  })
})

describe('resource ticks (§4.4)', () => {
  it('maps percent to a 0–12 fill', () => {
    expect(resourceTicks(0).filled).toBe(0)
    expect(resourceTicks(100).filled).toBe(SPINE_RESOURCE_TICKS)
    expect(resourceTicks(50).filled).toBe(6)
  })
  it('clamps out-of-range input', () => {
    expect(resourceTicks(-10).filled).toBe(0)
    expect(resourceTicks(150).filled).toBe(12)
  })
  it('goes amber only above 85%', () => {
    expect(resourceTicks(85).amber).toBe(false)
    expect(resourceTicks(86).amber).toBe(true)
    expect(resourceTicks(99).amber).toBe(true)
  })
})

describe('runs summary (§4.4)', () => {
  it('joins running + needs-you counts', () => {
    expect(runsSummary(2, 1).text).toBe('2 running, 1 needs you')
    expect(runsSummary(2, 0).text).toBe('2 running')
    expect(runsSummary(0, 3).text).toBe('3 needs you')
    expect(runsSummary(0, 0).text).toBe('No runs')
  })
  it('exposes the raw counts for colouring', () => {
    const s = runsSummary(2, 1)
    expect(s.running).toBe(2)
    expect(s.needsYou).toBe(1)
  })
})

describe('model status + latency (§4.4)', () => {
  it('maps reachability to an AgentState tint', () => {
    expect(modelStatusState('connected')).toBe('ready')
    expect(modelStatusState('connecting')).toBe('thinking')
    expect(modelStatusState('unreachable')).toBe('error')
    expect(modelStatusState('idle')).toBe('idle')
  })
  it('formats latency in ms then seconds', () => {
    expect(formatLatency(120)).toBe('120 ms')
    expect(formatLatency(999)).toBe('999 ms')
    expect(formatLatency(1200)).toBe('1.2 s')
    expect(formatLatency(-1)).toBe('— ms')
  })
})
