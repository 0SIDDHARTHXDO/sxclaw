import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { toolchainExecutableKey } from '@openassist/shared-contracts'
import type { CtestRun, DevelopmentPreferences } from '@openassist/shared-contracts'
import {
  CtestService, ctestIncludeSpec, ctestPlan,
  parseCtestConsole, parseCtestJson, parseCtestJunit,
  type CtestManagedResult, type CtestToolResult
} from './ctest-service'
import { defaultDevelopmentPreferences } from './development-preferences'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

const preferences = (): DevelopmentPreferences => ({ ...defaultDevelopmentPreferences(), configuration: 'Debug' })

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-v-ctest-unit-'))
  roots.push(root)
  mkdirSync(join(root, 'build'), { recursive: true })
  writeFileSync(join(root, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(UnitFixture LANGUAGES CXX)\nenable_testing()\n')
  writeFileSync(join(root, 'build', 'CMakeCache.txt'), [
    'CMAKE_GENERATOR:INTERNAL=Ninja',
    `CMAKE_HOME_DIRECTORY:INTERNAL=${root}`,
    'CMAKE_BUILD_TYPE:STRING=Debug',
    ''
  ].join('\n'))
  writeFileSync(join(root, 'build', 'CTestTestfile.cmake'), '# unit fixture only; CTest is injected\n')
  mkdirSync(join(root, 'tools'), { recursive: true })
  writeFileSync(join(root, 'tools', 'ctest.exe'), '')
  return root
}

const jsonFixture = (root: string, failName = 'beta.fail'): string => JSON.stringify({
  kind: 'ctestInfo',
  version: { major: 1, minor: 0 },
  backtraceGraph: {
    commands: ['add_test'],
    files: [join(root, 'CMakeLists.txt')],
    nodes: [
      { file: 0 },
      { command: 0, file: 0, line: 12, parent: 0 },
      { file: 0 },
      { command: 0, file: 0, line: 14, parent: 2 },
      { file: 0 },
      { command: 0, file: 0, line: 16, parent: 4 }
    ]
  },
  tests: [
    {
      name: 'alpha.pass', config: 'Debug', backtrace: 1,
      properties: [{ name: 'LABELS', value: ['fast', 'smoke'] }, { name: 'WORKING_DIRECTORY', value: join(root, 'build') }]
    },
    {
      name: failName, config: 'Debug', backtrace: 3,
      properties: [{ name: 'LABELS', value: ['slow'] }, { name: 'TIMEOUT', value: 30 }]
    },
    {
      name: 'gamma.disabled', config: 'Debug', backtrace: 5,
      properties: [{ name: 'DISABLED', value: true }, { name: 'LABELS', value: ['slow'] }]
    }
  ]
})

const junitFixture = (entries: readonly { name: string; state: 'run' | 'fail' | 'disabled'; output: string; message?: string }[]): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="(empty)" tests="${entries.length}">\n${entries.map((entry) => `
  <testcase name="${entry.name}" classname="${entry.name}" time="0.012" status="${entry.state}">
    ${entry.state === 'fail' ? `<failure message="${entry.message ?? 'Failed'}"/>` : ''}
    <properties><property name="cmake_labels" value="fast"/></properties>
    <system-out>${entry.output}</system-out>
  </testcase>`).join('')}\n</testsuite>\n`

const waitForRun = async (service: CtestService): Promise<CtestRun> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const run = service.state().find((entry) => entry.project === '')
    if (run !== undefined && run.state !== 'running') return run
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('CTest run did not finish')
}

interface Harness {
  readonly service: CtestService
  readonly starts: { argv: readonly string[]; label: string }[]
  readonly stopped: string[]
  setJson: (text: string) => void
  setCompletion: (result: CtestManagedResult) => void
  setWorkspace: (path: string) => void
}

function harness(root: string, initialJson = jsonFixture(root), completionDelayMs = 0): Harness {
  let workspaceRoot = root
  let json = initialJson
  let completion: CtestManagedResult = {
    run: { id: 'managed-1', state: 'passed', exitCode: 0, reason: 'exit' },
    output: ''
  }
  const starts: { argv: readonly string[]; label: string }[] = []
  const stopped: string[] = []
  const runTool = async (): Promise<CtestToolResult> => ({ stdout: json, stderr: '', exitCode: 0 })
  const service = new CtestService({
    getWorkspaceRoot: () => workspaceRoot,
    getPreferences: () => preferences(),
    getEnvironment: () => ({ PATH: 'C:\\tools', [toolchainExecutableKey('ctest')]: join(root, 'tools', 'ctest.exe') }),
    runTool,
    runManaged: async (input, hooks) => {
      starts.push({ argv: input.argv, label: input.label })
      hooks.onStart?.(completion.run)
      const junitAt = input.argv.indexOf('--output-junit')
      const junitPath = junitAt === -1 ? undefined : input.argv[junitAt + 1]
      if (completion.run.state !== 'stopped' && junitPath !== undefined) {
        writeFileSync(junitPath, junitFixture([
          { name: 'alpha.pass', state: 'run', output: 'pass output\n' },
          { name: 'beta.fail', state: 'fail', output: 'real failure\n', message: 'Failed' }
        ]))
      }
      hooks.onOutput?.('[1/2] pass\n')
      if (completionDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, completionDelayMs))
      return completion
    },
    stopManaged: (runId) => { stopped.push(runId) },
    now: () => 1_000,
    createId: () => 'ctest-run-id'
  })
  return {
    service,
    starts,
    stopped,
    setJson: (text) => { json = text },
    setCompletion: (result) => { completion = result },
    setWorkspace: (path) => { workspaceRoot = path }
  }
}

describe('CTest JSON discovery parser', () => {
  test('reads real test identities, labels, timeout, disabled state and in-workspace source', () => {
    const root = workspace()
    const json = jsonFixture(root)
    const parsed = parseCtestJson(json, root)
    expect(parsed.tests).toEqual([
      { id: 'ctest:1', index: 1, name: 'alpha.pass', labels: ['fast', 'smoke'], disabled: false, timeoutSeconds: null, source: { file: 'CMakeLists.txt', line: 12 } },
      { id: 'ctest:2', index: 2, name: 'beta.fail', labels: ['slow'], disabled: false, timeoutSeconds: 30, source: { file: 'CMakeLists.txt', line: 14 } },
      { id: 'ctest:3', index: 3, name: 'gamma.disabled', labels: ['slow'], disabled: true, timeoutSeconds: null, source: { file: 'CMakeLists.txt', line: 16 } }
    ])
    expect(parsed.labels).toEqual([{ name: 'fast', count: 1 }, { name: 'slow', count: 2 }, { name: 'smoke', count: 1 }])
    expect(parsed.configuration).toBe('Debug')
  })

  test('never exposes a source outside the owning workspace', () => {
    const root = workspace()
    const json = JSON.parse(jsonFixture(root)) as { backtraceGraph: { files: string[] } }
    json.backtraceGraph.files = ['C:/outside/CMakeLists.txt']
    const parsed = parseCtestJson(JSON.stringify(json), root)
    expect(parsed.tests[0]?.source).toBeNull()
  })

  test('rejects malformed and unsupported discovery documents', () => {
    const root = workspace()
    expect(() => parseCtestJson('not json', root)).toThrow(/valid JSON/u)
    expect(() => parseCtestJson(JSON.stringify({ kind: 'other', tests: [] }), root)).toThrow(/unsupported/u)
  })

  test('keeps duplicate names distinguishable by test number', () => {
    const root = workspace()
    const json = JSON.parse(jsonFixture(root)) as { tests: { name: string }[] }
    json.tests[1]!.name = 'alpha.pass'
    const parsed = parseCtestJson(JSON.stringify(json), root)
    expect(parsed.tests.map((test) => [test.id, test.name])).toEqual([['ctest:1', 'alpha.pass'], ['ctest:2', 'alpha.pass'], ['ctest:3', 'gamma.disabled']])
  })
})

describe('CTest result parsing and exact selection', () => {
  test('derives the exact -I selection without a regex or a name filter', () => {
    expect(() => ctestIncludeSpec([])).toThrow(/No runnable/u)
    expect(ctestIncludeSpec([4])).toBe('4,4')
    expect(ctestIncludeSpec([4, 2, 2])).toBe('2,2,1,4')
    expect(ctestIncludeSpec([1, 2, 3])).toBe('1,1,1,2,3')
  })

  test('parses JUnit statuses, durations, output and escaped messages', () => {
    const parsed = parseCtestJunit(junitFixture([
      { name: 'alpha.pass', state: 'run', output: 'pass output\n' },
      { name: 'beta.fail', state: 'fail', output: 'real failure\n', message: 'expected &lt;42&gt; &amp; got 0' },
      { name: 'gamma.disabled', state: 'disabled', output: 'Disabled' }
    ]))
    expect(parsed.map((entry) => entry.state)).toEqual(['passed', 'failed', 'skipped'])
    expect(parsed[0]?.durationMs).toBe(12)
    expect(parsed[1]?.failure).toBe('expected <42> & got 0')
    expect(parsed[1]?.output).toContain('real failure')
  })

  test('parses CTest console statuses for the no-JUnit fallback', () => {
    const parsed = parseCtestConsole([
      '    Start 1: alpha.pass',
      '1/3 Test #1: alpha.pass .......................   Passed    0.01 sec',
      '    Start 2: beta.fail',
      '2/3 Test #2: beta.fail ........................***Failed    0.02 sec',
      '    Start 3: gamma.disabled',
      '3/3 Test #3: gamma.disabled ...................***Not Run (Disabled)   0.00 sec',
      ''
    ].join('\n'))
    expect(parsed.get(1)?.state).toBe('passed')
    expect(parsed.get(2)?.state).toBe('failed')
    expect(parsed.get(3)?.state).toBe('skipped')
  })
})

describe('CtestService', () => {
  test('runs a real plan through the managed runner and attributes JUnit output per test', async () => {
    const root = workspace()
    const rig = harness(root)
    const [discovery] = await rig.service.discover('')
    expect(discovery?.state).toBe('ready')
    expect(discovery?.tests).toHaveLength(3)
    await rig.service.start('', null)
    const run = await waitForRun(rig.service)
    expect(run.state).toBe('failed')
    expect(run.cases.map((entry) => [entry.name, entry.state])).toEqual([
      ['alpha.pass', 'passed'], ['beta.fail', 'failed'], ['gamma.disabled', 'skipped']
    ])
    expect(run.cases[0]?.output).toContain('pass output')
    expect(run.cases[1]?.output).toContain('real failure')
    expect(run.cases[2]?.failure).toMatch(/Disabled/u)
    expect(rig.starts).toHaveLength(1)
    expect(rig.starts[0]?.argv).toContain('-I')
    // Disabled test 3 is excluded from the exact selection.
    expect(rig.starts[0]?.argv[rig.starts[0].argv.indexOf('-I') + 1]).toBe('1,1,1,2')
  })

  test('a selected run uses only its exact test number and can pass', async () => {
    const root = workspace()
    const rig = harness(root)
    await rig.service.discover('')
    rig.setJson(jsonFixture(root))
    const initial = await rig.service.start('', ['ctest:1'])
    const run = await waitForRun(rig.service)
    expect(initial.total).toBe(1)
    // The JUnit fixture also contains beta.fail, but only the selected test may be
    // projected into this run.
    expect(run.state).toBe('passed')
    expect(run.cases.map((entry) => [entry.name, entry.state])).toEqual([
      ['alpha.pass', 'passed'], ['beta.fail', 'not-run'], ['gamma.disabled', 'skipped']
    ])
    expect(rig.starts[0]?.argv[rig.starts[0].argv.indexOf('-I') + 1]).toBe('1,1')
  })

  test('cancellation stops the managed run and never reports unstarted tests as passed', async () => {
    const root = workspace()
    const rig = harness(root, jsonFixture(root), 60)
    await rig.service.discover('')
    rig.setCompletion({ run: { id: 'managed-cancel', state: 'stopped', exitCode: null, reason: 'stopped' }, output: '' })
    await rig.service.start('', null)
    rig.service.cancel()
    const run = await waitForRun(rig.service)
    expect(run.state).toBe('cancelled')
    expect(rig.stopped).toContain('managed-cancel')
    expect(run.cases.filter((entry) => entry.state === 'passed')).toHaveLength(0)
  })

  test('a workspace switch cancels the old CTest run and cannot redirect its results', async () => {
    const rootA = workspace()
    const rootB = workspace()
    const rig = harness(rootA, jsonFixture(rootA), 80)
    await rig.service.discover('')
    await rig.service.start('', null)
    rig.setWorkspace(rootB)
    // Reading state alone must reset the old workspace before discover is called.
    expect(rig.service.state()).toHaveLength(0)
    await rig.service.discover('')
    expect(rig.stopped).toContain('managed-1')
    expect(rig.service.state()).toHaveLength(0)
    await new Promise((resolve) => setTimeout(resolve, 100))
    // The late completion belongs to rootA and must not create a rootB row.
    expect(rig.service.state()).toHaveLength(0)
  })

  test('refuses stale test numbers when discovery changed before launch', async () => {
    const root = workspace()
    const rig = harness(root)
    await rig.service.discover('')
    rig.setJson(jsonFixture(root, 'renamed.fail'))
    await expect(rig.service.start('', ['ctest:1'])).rejects.toMatchObject({ code: 'E-CTEST-STALE' })
    expect(rig.starts).toHaveLength(0)
  })

  test('refuses disabled-only selections without launching CTest', async () => {
    const root = workspace()
    const rig = harness(root)
    await rig.service.discover('')
    await expect(rig.service.start('', ['ctest:3'])).rejects.toMatchObject({ code: 'E-CTEST-NO-RUNNABLE' })
    expect(rig.starts).toHaveLength(0)
  })

  test('reports a missing CTest executable as unavailable instead of inventing tests', async () => {
    const root = workspace()
    const service = new CtestService({
      getWorkspaceRoot: () => root,
      getPreferences: () => preferences(),
      getEnvironment: () => ({ PATH: '' }),
      runTool: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      runManaged: async () => ({ run: { id: 'x', state: 'passed', exitCode: 0 }, output: '' }),
      stopManaged: () => undefined,
      createId: () => 'unused'
    })
    const [discovery] = await service.discover('')
    expect(discovery?.state).toBe('unavailable')
    expect(discovery?.error).toMatch(/CTest is not available/u)
    expect(discovery?.tests).toHaveLength(0)
  })

  test('produces a bounded, validated plan for a configured build directory', () => {
    const root = workspace()
    const plan = ctestPlan(root, '', 'UnitFixture', preferences(), {}, () => 'C:/CMake/bin/ctest.exe')
    expect(plan.buildDirectory).toBe(join(root, 'build'))
    expect(plan.configuration).toBe('Debug')
    expect(plan.discoveryArgs).toEqual(['--test-dir', join(root, 'build'), '-C', 'Debug', '--show-only=json-v1'])
    expect(plan.ctestPath).toBe('C:/CMake/bin/ctest.exe')
  })
})
