import { describe, expect, it } from 'vitest'
import {
  breakpointCount,
  breakpointLines,
  breakpointsForFile,
  clearFile,
  normalizeBreakpointMap,
  normalizePath,
  setBreakpointDetails,
  samePath,
  toLaunchGroups,
  toggleBreakpoint,
  type BreakpointEntry,
  type BreakpointMap
} from './code-breakpoints'

/**
 * Unit tests for the pure breakpoint logic behind the CODE debugger gutter.
 * No Monaco, no store, no adapter — just the toggle → condition → serialize
 * transform the gutter click, the editor and the DAP launch all depend on.
 */
const entry = (line: number, condition: string | null = null, logMessage: string | null = null): BreakpointEntry =>
  ({ line, condition, logMessage })

describe('code-breakpoints', () => {
  it('adds two breakpoints, then a second toggle of one line removes it', () => {
    let map: BreakpointMap = {}
    map = toggleBreakpoint(map, 'src/a.ts', 20)
    map = toggleBreakpoint(map, 'src/a.ts', 5)
    expect(breakpointLines(map, 'src/a.ts')).toEqual([5, 20])
    // Toggling line 20 again clears it — a breakpoint is a switch, not a counter.
    map = toggleBreakpoint(map, 'src/a.ts', 20)
    expect(breakpointLines(map, 'src/a.ts')).toEqual([5])
  })

  it('sorts across insertion order', () => {
    let map: BreakpointMap = {}
    for (const line of [30, 10, 22, 1]) map = toggleBreakpoint(map, 'x.ts', line)
    expect(breakpointLines(map, 'x.ts')).toEqual([1, 10, 22, 30])
  })

  it('removes a file from the map when its last breakpoint is toggled off', () => {
    let map: BreakpointMap = toggleBreakpoint({}, 'only.ts', 3)
    expect(Object.keys(map)).toEqual(['only.ts'])
    map = toggleBreakpoint(map, 'only.ts', 3)
    expect(map['only.ts']).toBeUndefined()
    expect(Object.keys(map)).toEqual([])
  })

  it('ignores an out-of-range or non-integer line', () => {
    const base: BreakpointMap = { 'a.ts': [entry(4)] }
    expect(toggleBreakpoint(base, 'a.ts', 0)).toBe(base)
    expect(toggleBreakpoint(base, 'a.ts', -2)).toBe(base)
    expect(toggleBreakpoint(base, 'a.ts', 1.5)).toBe(base)
    expect(toggleBreakpoint(base, '', 2)).toBe(base)
  })

  it('counts breakpoints across files and clears one file', () => {
    const map: BreakpointMap = { 'a.ts': [entry(1), entry(2)], 'b.ts': [entry(9)] }
    expect(breakpointCount(map)).toBe(3)
    const cleared = clearFile(map, 'a.ts')
    expect(breakpointCount(cleared)).toBe(1)
    expect(cleared['a.ts']).toBeUndefined()
    // clearing an absent file returns the same reference (no needless churn)
    expect(clearFile(cleared, 'missing.ts')).toBe(cleared)
  })

  it('serializes to DAP launch groups in stable path order, skipping empties', () => {
    const map: BreakpointMap = {
      'z/late.ts': [entry(7)],
      'a/early.ts': [entry(2), entry(4)]
    }
    expect(toLaunchGroups(map)).toEqual([
      { path: 'a/early.ts', items: [{ line: 2, condition: null, logMessage: null }, { line: 4, condition: null, logMessage: null }] },
      { path: 'z/late.ts', items: [{ line: 7, condition: null, logMessage: null }] }
    ])
    // the returned arrays are fresh copies, not the map's internal ones
    const groups = toLaunchGroups(map)
    groups[0]?.items.push({ line: 999, condition: null, logMessage: null })
    expect(breakpointLines(map, 'a/early.ts')).toEqual([2, 4])
  })

  it('stores a condition and a logpoint on an existing line and serializes them', () => {
    let map: BreakpointMap = toggleBreakpoint({}, 'src/app.ts', 12)
    map = setBreakpointDetails(map, 'src/app.ts', 12, { condition: '  i === 3  ' })
    expect(breakpointsForFile(map, 'src/app.ts')).toEqual([entry(12, 'i === 3')])
    map = setBreakpointDetails(map, 'src/app.ts', 12, { logMessage: 'value={i}' })
    expect(breakpointsForFile(map, 'src/app.ts')).toEqual([entry(12, 'i === 3', 'value={i}')])
    expect(toLaunchGroups(map)).toEqual([
      { path: 'src/app.ts', items: [{ line: 12, condition: 'i === 3', logMessage: 'value={i}' }] }
    ])
    // Emptying both fields restores a plain line breakpoint.
    map = setBreakpointDetails(map, 'src/app.ts', 12, { condition: '', logMessage: '   ' })
    expect(breakpointsForFile(map, 'src/app.ts')).toEqual([entry(12)])
    // Editing a line that has no breakpoint changes nothing.
    const untouched = setBreakpointDetails(map, 'src/app.ts', 99, { condition: 'x' })
    expect(untouched).toBe(map)
  })

  it('normalizes legacy saved line arrays and rejects duplicates/out-of-range rows', () => {
    const restored = normalizeBreakpointMap({
      'legacy.ts': [3, 1, 3, 0, -1, 2.5],
      'mixed.ts': [entry(4, 'a === 1'), 4, entry(6, null, 'log {b}'), { line: 0, condition: null, logMessage: null }]
    })
    expect(restored['legacy.ts']).toEqual([entry(1), entry(3)])
    expect(restored['mixed.ts']).toEqual([entry(4, 'a === 1'), entry(6, null, 'log {b}')])
    expect(normalizeBreakpointMap(null)).toEqual({})
  })

  it('matches paths across separator styles for the stop-line highlight', () => {
    expect(normalizePath('src\\main\\index.ts')).toBe('src/main/index.ts')
    expect(samePath('src\\main\\index.ts', 'src/main/index.ts')).toBe(true)
    expect(samePath('src/a.ts', 'src/b.ts')).toBe(false)
  })
})
