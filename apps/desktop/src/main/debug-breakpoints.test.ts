import { describe, expect, it } from 'vitest'
import { normalizeDapBreakpointGroups, normalizeDapSourceBreakpoints } from './debug-breakpoints'

describe('DAP breakpoint normalization', () => {
  it('merges duplicate source groups and lets the last edit win', () => {
    expect(normalizeDapBreakpointGroups([
      { path: 'src/main.ts', items: [{ line: 10, condition: null, logMessage: null }, { line: 3, condition: 'x > 0', logMessage: null }] },
      { path: 'src/main.ts', items: [{ line: 10, condition: 'ready', logMessage: 'hit {x}' }] },
      { path: 'src/other.ts', items: [] }
    ])).toEqual([
      { path: 'src/main.ts', items: [{ line: 3, condition: 'x > 0', logMessage: null }, { line: 10, condition: 'ready', logMessage: 'hit {x}' }] },
      { path: 'src/other.ts', items: [] }
    ])
  })

  it('treats Windows path casing as one source when requested', () => {
    expect(normalizeDapBreakpointGroups([
      { path: 'C:/Work/App.ts', items: [{ line: 4, condition: null, logMessage: null }] },
      { path: 'c:/work/app.ts', items: [{ line: 8, condition: null, logMessage: null }] }
    ], (path) => path.replaceAll('\\', '/'), true)).toEqual([
      { path: 'C:/Work/App.ts', items: [{ line: 4, condition: null, logMessage: null }, { line: 8, condition: null, logMessage: null }] }
    ])
  })

  it('normalizes a live replacement deterministically', () => {
    expect(normalizeDapSourceBreakpoints([
      { line: 20, condition: null, logMessage: null },
      { line: 2, condition: 'count > 1', logMessage: null },
      { line: 20, condition: null, logMessage: 'count={count}' }
    ])).toEqual([
      { line: 2, condition: 'count > 1', logMessage: null },
      { line: 20, condition: null, logMessage: 'count={count}' }
    ])
  })
})
