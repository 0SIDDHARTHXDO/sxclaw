import { describe, expect, it } from 'vitest'
import {
  platformInsetPx,
  windowControlsMode,
  searchTriggerWidthPx,
  collapseBreadcrumb,
  isCrumbEllipsis,
  agentStatusView,
  type Crumb,
} from './chromeModel'

describe('platform inset + window controls (§8.4)', () => {
  it('insets 76px on mac for the traffic lights, 12px elsewhere', () => {
    expect(platformInsetPx('mac')).toBe(76)
    expect(platformInsetPx('win')).toBe(12)
    expect(platformInsetPx('linux')).toBe(12)
  })
  it('gates window controls by platform', () => {
    expect(windowControlsMode('mac')).toBe('none')
    expect(windowControlsMode('win')).toBe('native-overlay')
    expect(windowControlsMode('linux')).toBe('custom')
  })
})

describe('search trigger width (§4.3)', () => {
  it('is 360 at ≥1440 and 280 below', () => {
    expect(searchTriggerWidthPx(2560)).toBe(360)
    expect(searchTriggerWidthPx(1440)).toBe(360)
    expect(searchTriggerWidthPx(1439)).toBe(280)
    expect(searchTriggerWidthPx(1180)).toBe(280)
  })
})

const crumbs = (...labels: string[]): Crumb[] => labels.map((label, i) => ({ id: `c${i}`, label }))

describe('breadcrumb collapse (§4.3)', () => {
  it('passes short trails through untouched', () => {
    expect(collapseBreadcrumb(crumbs('Tasks', 'Build shell'))).toHaveLength(2)
    expect(collapseBreadcrumb(crumbs('A', 'B', 'C'))).toHaveLength(3)
  })
  it('keeps a single hidden crumb inline rather than behind a menu', () => {
    // 3 crumbs over a budget of 2 → only "B" would hide, so show it inline (no ellipsis).
    const out = collapseBreadcrumb(crumbs('A', 'B', 'C'), 2)
    expect(out).toHaveLength(3)
    expect(out.some(isCrumbEllipsis)).toBe(false)
    expect((out[1] as Crumb).label).toBe('B')
  })
  it('collapses the middle into one ellipsis node keeping first + last', () => {
    const out = collapseBreadcrumb(crumbs('A', 'B', 'C', 'D', 'E'), 3)
    expect(out).toHaveLength(3)
    const mid = out[1]!
    expect(isCrumbEllipsis(mid)).toBe(true)
    if (isCrumbEllipsis(mid)) expect(mid.hidden.map((c) => c.label)).toEqual(['B', 'C', 'D'])
    expect((out[0] as Crumb).label).toBe('A')
    expect((out[2] as Crumb).label).toBe('E')
  })
})

describe('agent status line (§4.3)', () => {
  it('formats the documented phrasings', () => {
    expect(agentStatusView({ state: 'idle' }).text).toBe('Idle')
    expect(agentStatusView({ state: 'thinking', detail: 'Planning 4 steps' }).text).toBe('Thinking: Planning 4 steps')
    expect(agentStatusView({ state: 'executing', step: 2, totalSteps: 5 }).text).toBe('Running: Step 2 of 5')
    expect(agentStatusView({ state: 'waiting', detail: 'Approve sending email' }).text).toBe('Needs you: Approve sending email')
  })
  it('forwards state to the Core and derives arc progress from steps', () => {
    const v = agentStatusView({ state: 'executing', step: 2, totalSteps: 5 })
    expect(v.coreState).toBe('executing')
    expect(v.progress).toBeCloseTo(0.4)
    expect(agentStatusView({ state: 'thinking' }).progress).toBe(0)
  })
})
