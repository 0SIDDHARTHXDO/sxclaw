/**
 * Debugger contract tests: persisted breakpoints (legacy + conditional/logpoint),
 * the launch/attach inputs and the session payload the renderer validates.
 */

import { describe, expect, it } from 'vitest'
import { codeUiStateSchema } from './code-workspace'
import { dapAttachInputSchema, dapLaunchInputSchema, dapSessionSchema } from './ide'

const uiState = (breakpoints: unknown): unknown => ({
  sidebarTab: 'debug',
  sidebarWidth: 272,
  sidebarCollapsed: false,
  openTabs: ['main.js'],
  activeTab: 'main.js',
  breakpoints
})

describe('persisted breakpoints', () => {
  it('accepts the legacy number[] rows so old workspaces still open', () => {
    const parsed = codeUiStateSchema.parse(uiState({ 'main.js': [3, 7] }))
    expect(parsed.breakpoints).toEqual({ 'main.js': [3, 7] })
  })

  it('accepts conditional and logpoint rows', () => {
    const parsed = codeUiStateSchema.parse(uiState({
      'main.js': [
        { line: 3, condition: 'n === 2', logMessage: null },
        { line: 7, condition: null, logMessage: 'value={n}' }
      ]
    }))
    expect(parsed.breakpoints['main.js']).toEqual([
      { line: 3, condition: 'n === 2', logMessage: null },
      { line: 7, condition: null, logMessage: 'value={n}' }
    ])
  })

  it('defaults the optional fields on a saved entry', () => {
    const parsed = codeUiStateSchema.parse(uiState({ 'main.js': [{ line: 4 }] }))
    expect(parsed.breakpoints['main.js']).toEqual([{ line: 4, condition: null, logMessage: null }])
  })

  it('refuses a non-positive/zero line in either shape', () => {
    expect(codeUiStateSchema.safeParse(uiState({ 'main.js': [0] })).success).toBe(false)
    expect(codeUiStateSchema.safeParse(uiState({ 'main.js': [{ line: -1 }] })).success).toBe(false)
  })
})

describe('debug inputs', () => {
  it('requires launch breakpoint items and defaults their details', () => {
    const parsed = dapLaunchInputSchema.parse({
      adapterId: 'node-inspector',
      program: 'main.js',
      breakpoints: [{ path: 'main.js', items: [{ line: 3 }] }]
    })
    expect(parsed.breakpoints[0]?.items[0]).toEqual({ line: 3, condition: null, logMessage: null })
    expect(parsed.stopOnEntry).toBe(false)
  })

  it('accepts exactly one attach target', () => {
    expect(dapAttachInputSchema.safeParse({ adapterId: 'node-inspector', port: 9229 }).success).toBe(true)
    expect(dapAttachInputSchema.safeParse({ adapterId: 'node-inspector', url: 'ws://127.0.0.1:9229/abc' }).success).toBe(true)
    expect(dapAttachInputSchema.safeParse({ adapterId: 'node-inspector' }).success).toBe(false)
    expect(dapAttachInputSchema.safeParse({ adapterId: 'node-inspector', port: 9229, url: 'ws://127.0.0.1:9229/abc' }).success).toBe(false)
  })
})

describe('dapSessionSchema', () => {
  it('fills endpoint/output/capability defaults and validates breakpoint rows', () => {
    const session = dapSessionSchema.parse({
      id: '3f1d1e64-0f2b-4f9a-9f3e-2f0f1b6c8a11',
      adapterId: 'node-inspector',
      state: 'stopped',
      error: null,
      startedAt: 1,
      program: null,
      attached: true,
      capabilities: {
        conditionalBreakpoints: true,
        logpoints: true,
        evaluate: true,
        restart: false,
        attach: true,
        sourceMaps: false
      },
      breakpoints: [{ id: null, verified: true, line: 3, path: 'main.js', condition: 'n === 1', logMessage: null, message: null }],
      threads: [],
      stackFrames: [],
      variables: [],
      lastStop: null
    })
    expect(session.endpoint).toBeNull()
    expect(session.output).toEqual([])
    expect(session.breakpoints[0]?.condition).toBe('n === 1')
  })
})
