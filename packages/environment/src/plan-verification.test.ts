import { describe, expect, it } from 'vitest'
import type { EnvPlan } from '@openassist/shared-contracts'
import {
  environmentPlanId,
  executableCommandName,
  normalizeExecutablePath,
  parsePathLookup,
  pathsMatch
} from './plan-verification'

/**
 * E2's plan identity and path comparison.
 *
 * These are the pure rules the verification UI depends on: an unchanged environment
 * must keep one identity, a changed PATH must change it, and path equality must fold
 * Windows case while staying case-sensitive on POSIX.
 */

const plan = (overrides: Partial<EnvPlan> = {}): EnvPlan => ({
  workspaceRoot: 'C:/work/app',
  variables: [{ key: 'JAVA_HOME', value: 'C:/jdk', origin: 'composer', reason: 'from jdk' }],
  path: [{ directory: 'C:/node', origin: 'project', reason: 'node 22' }],
  resolved: [{
    tool: 'node',
    toolchainId: 'node-1',
    version: '22.11.0',
    path: 'C:/node/node.exe',
    source: 'path',
    reason: 'from .nvmrc'
  }],
  computedAt: 1_000,
  ...overrides
})

describe('E2 plan identity', () => {
  it('is stable when only the composition timestamp changes', () => {
    expect(environmentPlanId(plan({ computedAt: 1_000 }))).toBe(environmentPlanId(plan({ computedAt: 9_999 })))
  })

  it('changes when the PATH order or a resolved executable changes', () => {
    const base = environmentPlanId(plan())
    expect(environmentPlanId(plan({
      path: [
        { directory: 'C:/node', origin: 'project', reason: 'node 22' },
        { directory: 'C:/tools', origin: 'inherited', reason: 'inherited' }
      ]
    }))).not.toBe(base)
    expect(environmentPlanId(plan({
      resolved: [{
        tool: 'node',
        toolchainId: 'node-2',
        version: '20.0.0',
        path: 'C:/node20/node.exe',
        source: 'path',
        reason: 'from .nvmrc'
      }]
    }))).not.toBe(base)
  })

  it('changes when the workspace root changes', () => {
    expect(environmentPlanId(plan({ workspaceRoot: 'C:/work/other' }))).not.toBe(environmentPlanId(plan()))
  })

  it('is formatted as a short, prefixed hash', () => {
    expect(environmentPlanId(plan())).toMatch(/^plan-[0-9a-f]{16}$/)
  })
})

describe('executable command names', () => {
  it('strips directories and Windows executable extensions', () => {
    expect(executableCommandName('C:\\Program Files\\nodejs\\node.exe')).toBe('node')
    expect(executableCommandName('C:/jdk/bin/java.EXE')).toBe('java')
    expect(executableCommandName('/usr/local/bin/python3.12')).toBe('python3.12')
    expect(executableCommandName('C:\\tools\\npm.cmd')).toBe('npm')
  })
})

describe('path comparison', () => {
  it('folds case and separators on Windows only', () => {
    expect(pathsMatch('C:\\Node\\NODE.EXE', 'c:/node/node.exe', 'win32')).toBe(true)
    expect(pathsMatch('/usr/bin/node', '/usr/bin/Node', 'linux')).toBe(false)
    expect(normalizeExecutablePath('C:\\a\\b\\', 'win32')).toBe('c:/a/b')
    expect(normalizeExecutablePath('/a/b/', 'darwin')).toBe('/a/b')
  })

  it('never treats an empty or absent observation as a match', () => {
    expect(pathsMatch('/usr/bin/node', null, 'linux')).toBe(false)
    expect(pathsMatch('/usr/bin/node', '  ', 'linux')).toBe(false)
  })
})

describe('PATH lookup output parsing', () => {
  it('takes the first match, unquotes it, and ignores blank lines', () => {
    expect(parsePathLookup('\r\n"C:\\Program Files\\nodejs\\node.exe"\r\nC:\\other\\node.exe\r\n'))
      .toBe('C:\\Program Files\\nodejs\\node.exe')
    expect(parsePathLookup('/usr/bin/node\n/usr/local/bin/node\n')).toBe('/usr/bin/node')
  })

  it('returns null when nothing was printed', () => {
    expect(parsePathLookup('')).toBeNull()
    expect(parsePathLookup('\n \r\n')).toBeNull()
  })
})
