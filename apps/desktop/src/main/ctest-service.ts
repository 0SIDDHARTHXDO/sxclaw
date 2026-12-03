/**
 * Real CTest Explorer (Session V).
 *
 * Discovery uses CTest's documented JSON v1 output. Execution delegates to the
 * installed CTest CLI through the existing managed task runner (trust gate,
 * composed environment, bounded output, process-tree cancellation) and reads
 * CTest's JUnit output for per-test attribution. The renderer never supplies a
 * command, executable, build directory or regex.
 *
 * Nothing here invents a test, a pass or a skip. A disabled test is listed as
 * skipped from CTest's own metadata; a selected test CTest did not report is
 * shown as "not run", never as passed.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import { randomUUID } from 'node:crypto'
import type {
  CtestCase,
  CtestCaseRun,
  CtestCaseRunState,
  CtestDiscovery,
  CtestLabel,
  CtestRun,
  DevelopmentPreferences,
  CodeTaskRun
} from '@openassist/shared-contracts'
import { cmakeConfinedPath, readCmakeFileModel } from './cmake-file-api'
import {
  CmakePresetError,
  readCmakePresets,
  selectedConfigurePreset,
  selectedTestPreset,
  type ResolvedCmakePreset
} from './cmake-presets'
import { readNativeProjects } from './native-debug'
import { resolveExecutable } from '@openassist/computer-use'

export class CtestError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'CtestError' }
}

export interface CtestToolResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number | null
}
export type CtestToolRunner = (
  file: string,
  args: readonly string[],
  timeoutMs: number,
  environment: Readonly<Record<string, string>>,
  cwd: string
) => Promise<CtestToolResult>

export interface CtestManagedResult {
  readonly run: Pick<CodeTaskRun, 'id' | 'state' | 'exitCode' | 'reason'>
  readonly output: string
}
export interface CtestManagedHooks {
  readonly onStart?: (run: Pick<CodeTaskRun, 'id' | 'state' | 'exitCode' | 'reason'>) => void
  readonly onOutput?: (chunk: string) => void
}
export type CtestManagedRunner = (
  input: {
    label: string
    argv: readonly string[]
    cwd: string
    environment: Readonly<Record<string, string>>
    buildDirectory: string
    configuration: string | null
  },
  hooks: CtestManagedHooks
) => Promise<CtestManagedResult>

export interface CtestServiceOptions {
  readonly getWorkspaceRoot: () => string | null
  readonly getPreferences: (project: string) => DevelopmentPreferences
  readonly getEnvironment: () => Readonly<Record<string, string>>
  readonly runTool: CtestToolRunner
  readonly runManaged: CtestManagedRunner
  readonly stopManaged: (runId: string) => void
  readonly redactOutput?: (output: string, values: readonly string[]) => string
  readonly getSecretValues?: () => readonly string[]
  readonly onEvent?: (run: CtestRun) => void
  readonly now?: () => number
  readonly createId?: () => string
}

export interface CtestPlan {
  readonly project: string
  readonly projectName: string
  readonly projectDirectory: string
  readonly buildDirectory: string
  readonly buildDirectoryRel: string
  readonly configurePreset: ResolvedCmakePreset | null
  readonly testPreset: ResolvedCmakePreset | null
  readonly generator: string | null
  readonly configuration: string | null
  readonly ctestPath: string | null
  readonly discoveryArgs: readonly string[]
  readonly baseRunArgs: readonly string[]
}

const TEST_LIMIT = 1_000
const JSON_CAP = 512 * 1024
const JUNIT_CAP = 16 * 1024 * 1024
const CASE_OUTPUT_CAP = 20_000
const TOTAL_OUTPUT_CAP = 400_000
const DISCOVERY_TIMEOUT_MS = 45_000
const EMIT_INTERVAL_MS = 120
const posix = (value: string): string => value.replace(/\\/gu, '/')
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const clean = (value: string, max: number): string =>
  value.replace(/\u001B\[[0-?]*[ -/]*[@-~]/gu, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/gu, '').slice(0, max)

function within(root: string, path: string): string | null {
  try {
    const rel = relative(root, path)
    return rel !== '' && !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..\\`) && !rel.startsWith('../')
      ? posix(rel)
      : null
  } catch {
    return null
  }
}

function sourceFor(root: string, graph: Record<string, unknown>, backtrace: unknown): { file: string; line: number } | null {
  if (typeof backtrace !== 'number' || !Number.isInteger(backtrace)) return null
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : []
  const files = Array.isArray(graph.files) ? graph.files : []
  let index = backtrace
  for (let depth = 0; depth < 32; depth += 1) {
    const node = nodes[index]
    if (!record(node)) return null
    if (typeof node.file === 'number' && typeof node.line === 'number' && Number.isInteger(node.line) && node.line > 0) {
      const file = files[node.file]
      if (typeof file !== 'string' || file.length === 0 || file.length > 1_024) return null
      const workspaceRelative = within(root, file)
      if (workspaceRelative === null) return null
      return { file: workspaceRelative, line: node.line }
    }
    if (typeof node.parent !== 'number') return null
    index = node.parent
  }
  return null
}

export interface ParsedCtestJson {
  readonly tests: readonly CtestCase[]
  readonly labels: readonly CtestLabel[]
  readonly configuration: string | null
  readonly notes: readonly string[]
}

/** Parse CTest `--show-only=json-v1`. Unknown or malformed fields are not guessed. */
export function parseCtestJson(text: string, workspaceRoot: string): ParsedCtestJson {
  if (text.length > JSON_CAP) throw new CtestError('E-CTEST-DISCOVERY-LIMIT', 'CTest discovery output exceeded the bounded 512 KiB capture.')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new CtestError('E-CTEST-DISCOVERY-JSON', 'CTest did not return valid JSON test metadata. The installed CTest may not support --show-only=json-v1.')
  }
  if (!record(value) || value.kind !== 'ctestInfo' || !Array.isArray(value.tests)) {
    throw new CtestError('E-CTEST-DISCOVERY-JSON', 'CTest returned an unsupported discovery document.')
  }
  if (value.tests.length > TEST_LIMIT) {
    throw new CtestError('E-CTEST-DISCOVERY-LIMIT', `This build declares ${value.tests.length} tests; the Test Explorer is bounded to ${TEST_LIMIT} per project. Use CTest directly for a larger suite.`)
  }
  const graph = record(value.backtraceGraph) ? value.backtraceGraph : {}
  const tests: CtestCase[] = []
  const labels = new Map<string, number>()
  const notes: string[] = []
  let configuration: string | null = null
  let skipped = 0
  for (const [arrayIndex, raw] of value.tests.entries()) {
    if (!record(raw) || typeof raw.name !== 'string' || raw.name.length === 0 || raw.name.length > 1_000) {
      skipped += 1
      continue
    }
    const index = arrayIndex + 1
    const props = new Map<string, unknown>()
    if (Array.isArray(raw.properties)) {
      for (const property of raw.properties.slice(0, 64)) {
        if (record(property) && typeof property.name === 'string' && !props.has(property.name)) props.set(property.name, property.value)
      }
    }
    const rawLabels = props.get('LABELS')
    const testLabels = (Array.isArray(rawLabels) ? rawLabels : typeof rawLabels === 'string' ? rawLabels.split(';') : [])
      .filter((label): label is string => typeof label === 'string' && label.length > 0 && label.length <= 100)
      .slice(0, 20)
    for (const label of testLabels) labels.set(label, (labels.get(label) ?? 0) + 1)
    const rawTimeout = props.get('TIMEOUT')
    const timeout = typeof rawTimeout === 'number' && Number.isFinite(rawTimeout)
      ? Math.max(0, Math.min(86_400, rawTimeout))
      : null
    if (configuration === null && typeof raw.config === 'string' && raw.config.length > 0 && raw.config.length <= 40) configuration = raw.config
    tests.push({
      id: `ctest:${index}`,
      index,
      name: raw.name,
      labels: testLabels,
      disabled: props.get('DISABLED') === true,
      timeoutSeconds: timeout,
      source: sourceFor(workspaceRoot, graph, raw.backtrace)
    })
  }
  if (skipped > 0) notes.push(`${skipped} CTest entr${skipped === 1 ? 'y was' : 'ies were'} ignored because the metadata was not a bounded named test.`)
  return {
    tests,
    labels: [...labels.entries()].map(([name, count]) => ({ name, count })).sort((left, right) => left.name.localeCompare(right.name)).slice(0, 100),
    configuration,
    notes
  }
}

const normaliseProject = (project: string): string => project.replace(/\\/gu, '/').replace(/^\.\/+/u, '').replace(/\/+$/u, '')

/** Build the exact CTest plan from saved, validated CMake preferences. */
export function ctestPlan(
  workspaceRoot: string,
  project: string,
  projectName: string,
  preferences: DevelopmentPreferences,
  environment: Readonly<Record<string, string>>,
  resolve: (command: string, options: { env: Readonly<Record<string, string>> }) => string | null = resolveExecutable
): CtestPlan {
  const normalized = normaliseProject(project)
  const projectDirectory = cmakeConfinedPath(workspaceRoot, normalized || '.')
  let configurePreset: ResolvedCmakePreset | null = null
  let testPreset: ResolvedCmakePreset | null = null
  const hasPreset = preferences.configurePreset !== '' || preferences.buildPreset !== '' || preferences.testPreset !== ''
  if (hasPreset) {
    const catalog = readCmakePresets(workspaceRoot, normalized)
    configurePreset = selectedConfigurePreset(workspaceRoot, catalog, preferences)
    testPreset = selectedTestPreset(workspaceRoot, catalog, preferences)
    if (testPreset !== null && configurePreset === null) {
      throw new CmakePresetError('E-CMAKE-PRESET-CONFIGURATION', `Test preset "${testPreset.name}" does not resolve to a configure preset.`)
    }
    if (testPreset !== null && configurePreset !== null && testPreset.configurePreset !== configurePreset.name) {
      throw new CmakePresetError('E-CMAKE-PRESET-CONFLICT', `Test preset "${testPreset.name}" belongs to configure preset "${testPreset.configurePreset ?? '(none)'}", not "${configurePreset.name}".`)
    }
  }
  const model = readCmakeFileModel(workspaceRoot, normalized, preferences, configurePreset?.buildDirectoryRel)
  const buildDirectory = configurePreset?.buildDirectory ?? cmakeConfinedPath(workspaceRoot, model.buildDirectory, true)
  const buildDirectoryRel = posix(relative(workspaceRoot, buildDirectory))
  const generator = configurePreset?.generator ?? model.generator
  const configuration = model.configurations.includes(preferences.configuration)
    ? preferences.configuration
    : configurePreset?.configuration ?? model.configurations[0] ?? null
  // Do not search a project-local node_modules/.bin first: CTest must come from an
  // explicitly selected toolchain or the composed PATH, never from workspace content.
  const ctestPath = resolve('ctest', { env: environment })
  const baseRunArgs = testPreset !== null
    ? ['--preset', testPreset.name]
    : ['--test-dir', buildDirectory, ...(configuration === null ? [] : ['-C', configuration])]
  return {
    project: normalized,
    projectName,
    projectDirectory,
    buildDirectory,
    buildDirectoryRel,
    configurePreset,
    testPreset,
    generator,
    configuration,
    ctestPath,
    discoveryArgs: [...baseRunArgs, '--show-only=json-v1'],
    baseRunArgs
  }
}

const decodeXml = (value: string): string => value
  .replace(/&#x([0-9a-f]+);/giu, (_match, hex: string) => {
    const code = Number.parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd'
  })
  .replace(/&#(\d+);/gu, (_match, decimal: string) => {
    const code = Number.parseInt(decimal, 10)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd'
  })
  .replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')

function attrs(text: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const match of text.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/gu)) {
    if (match[1] !== undefined) result[match[1]] = decodeXml(match[2] ?? '')
  }
  return result
}

export interface CtestJunitCase {
  readonly name: string
  readonly state: CtestCaseRunState
  readonly durationMs: number | null
  readonly output: string
  readonly failure: string | null
}

const junitState = (status: string | undefined, body: string): CtestCaseRunState => {
  if (/<failure\b/iu.test(body) || /<error\b/iu.test(body)) {
    return /timeout|timed out/iu.test(body) ? 'timed-out' : 'failed'
  }
  if (/<skipped\b/iu.test(body)) return 'skipped'
  switch (status) {
    case 'disabled': return 'skipped'
    case 'skip':
    case 'skipped': return 'skipped'
    case 'notrun':
    case 'not-run': return 'not-run'
    case 'timeout': return 'timed-out'
    case 'fail':
    case 'failed': return 'failed'
    case 'run':
    case 'passed': return 'passed'
    default: return 'not-run'
  }
}

/** Parse CTest's JUnit output. It carries every selected test's status/output. */
export function parseCtestJunit(text: string): readonly CtestJunitCase[] {
  if (text.length > JUNIT_CAP) throw new CtestError('E-CTEST-RESULT-LIMIT', 'CTest JUnit output exceeded the bounded 16 MiB capture.')
  const results: CtestJunitCase[] = []
  const pattern = /<testcase\b([^>]*?)\/>|<testcase\b([^>]*)>([\s\S]*?)<\/testcase>/gu
  for (const match of text.matchAll(pattern)) {
    if (results.length >= TEST_LIMIT) break
    const header = match[1] ?? match[2] ?? ''
    const body = match[3] ?? ''
    const attributes = attrs(header)
    const name = attributes['name']
    if (name === undefined || name.length === 0 || name.length > 1_000) continue
    const seconds = attributes['time'] === undefined ? Number.NaN : Number(attributes['time'])
    const failure = /<failure\b([^>]*)>/iu.exec(body)
    const message = failure === null ? null : attrs(failure[1] ?? '')['message'] ?? null
    const systemOut = /<system-out>([\s\S]*?)<\/system-out>/iu.exec(body)?.[1] ?? ''
    const systemErr = /<system-err>([\s\S]*?)<\/system-err>/iu.exec(body)?.[1] ?? ''
    results.push({
      name,
      state: junitState(attributes['status'], body),
      durationMs: Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1_000) : null,
      output: clean(decodeXml(`${systemOut}${systemErr}`), CASE_OUTPUT_CAP),
      failure: message === null ? null : clean(message, 2_000)
    })
  }
  return results
}

export interface CtestConsoleCase {
  readonly state: CtestCaseRunState
  readonly durationMs: number | null
  readonly output: string
}

/** Fallback parser for CTest's console report (used only when JUnit is absent). */
export function parseCtestConsole(text: string): ReadonlyMap<number, CtestConsoleCase> {
  const results = new Map<number, CtestConsoleCase>()
  const output = new Map<number, string>()
  let current: number | null = null
  for (const line of text.split(/\r?\n/u).slice(0, 50_000)) {
    const start = /^\s*Start\s+(\d+):\s*(.*)$/u.exec(line)
    if (start !== null) {
      current = Number(start[1])
      output.set(current, `${start[2] ?? ''}\n`)
      continue
    }
    if (current !== null) output.set(current, `${output.get(current) ?? ''}${line}\n`)
    const status = /^\s*(?:\d+\/\d+\s+)?Test\s+#(\d+):\s+.*?(Passed|Failed|Timeout|Not Run|Skipped|Exception|Subprocess aborted)(?:\s+\(([^)]*)\))?\s+([0-9.]+)\s+sec\b/u.exec(line)
    if (status === null) continue
    const number = Number(status[1])
    const token = status[2] ?? ''
    const detail = status[3] ?? ''
    const state: CtestCaseRunState = token === 'Passed'
      ? 'passed'
      : token === 'Failed' || token === 'Exception' || token === 'Subprocess aborted'
        ? 'failed'
        : token === 'Timeout' ? 'timed-out' : /disabled/iu.test(detail) ? 'skipped' : 'not-run'
    results.set(number, {
      state,
      durationMs: Math.round(Number(status[4]) * 1_000),
      output: clean(output.get(number) ?? '', CASE_OUTPUT_CAP)
    })
    current = null
  }
  return results
}

/** Exact CTest `-I` selector for the discovered test numbers. */
export function ctestIncludeSpec(indices: readonly number[]): string {
  const sorted = [...new Set(indices)].sort((left, right) => left - right)
  if (sorted.length === 0) throw new CtestError('E-CTEST-NO-TESTS', 'No runnable CTest tests were selected.')
  if (sorted.length === 1) return `${sorted[0]},${sorted[0]}`
  return `${sorted[0]},${sorted[0]},1,${sorted.slice(1).join(',')}`
}

interface ActiveRun {
  readonly runId: string
  readonly workspace: string
  readonly plan: CtestPlan
  readonly discovery: CtestDiscovery
  readonly selected: ReadonlySet<number>
  readonly runnable: readonly CtestCase[]
  readonly env: Readonly<Record<string, string>>
  readonly secretValues: readonly string[]
  readonly tempDirectory: string
  readonly junitPath: string
  run: CtestRun
  output: string
  outputTruncated: boolean
  managedRunId: string | null
  cancelRequested: boolean
  timer: ReturnType<typeof setTimeout> | null
  finished: boolean
}

const TERMINAL_CASE_STATES: ReadonlySet<CtestCaseRunState> = new Set(['passed', 'failed', 'skipped', 'not-run', 'cancelled', 'timed-out'])

export class CtestService {
  readonly #options: CtestServiceOptions
  readonly #now: () => number
  readonly #createId: () => string
  readonly #discoveries = new Map<string, CtestDiscovery>()
  readonly #runs = new Map<string, CtestRun>()
  #current: ActiveRun | null = null
  #workspace: string | null = null
  #disposed = false

  constructor(options: CtestServiceOptions) {
    this.#options = options
    this.#now = options.now ?? (() => Date.now())
    this.#createId = options.createId ?? (() => randomUUID())
  }

  #syncWorkspace(): string | null {
    const root = this.#options.getWorkspaceRoot()
    if (this.#workspace !== root) {
      this.#discardActive()
      this.#discoveries.clear()
      this.#runs.clear()
      this.#workspace = root
    }
    return root
  }

  #root(): string {
    if (this.#disposed) throw new CtestError('E-CTEST-DISPOSED', 'This CTest session has been closed.')
    const root = this.#syncWorkspace()
    if (root === null) throw new CtestError('E-CTEST-NO-WORKSPACE', 'Open a workspace before reading or running CTest tests.')
    return root
  }

  /** Cancel and detach the old workspace's process BEFORE its late result can arrive. */
  #discardActive(): void {
    const active = this.#current
    if (active === null) return
    this.#cancelManaged(active)
    if (active.timer !== null) { clearTimeout(active.timer); active.timer = null }
    active.finished = true
    this.#current = null
    try { rmSync(active.tempDirectory, { recursive: true, force: true }) } catch { /* best-effort */ }
  }

  #redact(value: string): string {
    const secrets = this.#options.getSecretValues?.() ?? []
    return this.#options.redactOutput === undefined ? value : this.#options.redactOutput(value, secrets)
  }

  #emit(run: CtestRun, workspace: string): void {
    if (this.#disposed || this.#options.getWorkspaceRoot() !== workspace) return
    try { this.#options.onEvent?.(run) } catch { /* a listener never breaks a run */ }
  }

  current(): CtestRun | null {
    this.#syncWorkspace()
    return this.#current?.run ?? null
  }

  state(): readonly CtestRun[] {
    this.#syncWorkspace()
    const runs = [...this.#runs.values()]
    if (this.#current !== null) runs.push(this.#current.run)
    const unique = new Map<string, CtestRun>()
    for (const run of runs) unique.set(run.id, run)
    return [...unique.values()].sort((left, right) => right.startedAt - left.startedAt).slice(0, 12)
  }

  async discover(project?: string): Promise<readonly CtestDiscovery[]> {
    const root = this.#root()
    const native = await readNativeProjects(root)
    const selected = project === undefined ? native : native.filter((entry) => entry.path === normaliseProject(project))
    if (project !== undefined && selected.length === 0) {
      throw new CtestError('E-CTEST-PROJECT', 'This project is not a detected CMake project in the owning workspace.')
    }
    const discoveries: CtestDiscovery[] = []
    for (const entry of selected.slice(0, 20)) {
      const discovery = await this.#discoverOne(root, entry.path, entry.name ?? entry.path.split('/').at(-1) ?? 'CMake project')
      if (this.#disposed || this.#options.getWorkspaceRoot() !== root) throw new CtestError('E-CTEST-WORKSPACE', 'The workspace changed while CTest tests were being discovered.')
      discoveries.push(discovery)
    }
    return discoveries
  }

  async #discoverOne(root: string, project: string, projectName: string): Promise<CtestDiscovery> {
    const preferences = this.#options.getPreferences(project)
    const environment = this.#options.getEnvironment()
    let plan: CtestPlan
    try {
      plan = ctestPlan(root, project, projectName, preferences, environment)
    } catch (error) {
      const discovery: CtestDiscovery = {
        project,
        projectName,
        state: 'unavailable',
        configurePreset: preferences.configurePreset || null,
        testPreset: preferences.testPreset || null,
        generator: null,
        configuration: null,
        buildDirectory: '',
        tests: [],
        labels: [],
        notes: [],
        error: error instanceof Error ? clean(error.message, 2_000) : 'The CTest plan could not be resolved.',
        discoveredAt: this.#now()
      }
      this.#discoveries.set(project, discovery)
      return discovery
    }
    if (plan.ctestPath === null) {
      const discovery: CtestDiscovery = {
        project, projectName, state: 'unavailable',
        configurePreset: plan.configurePreset?.name ?? null,
        testPreset: plan.testPreset?.name ?? null,
        generator: plan.generator,
        configuration: plan.configuration,
        buildDirectory: plan.buildDirectoryRel,
        tests: [], labels: [],
        notes: [],
        error: 'CTest is not available in the composed environment. Select the installed CMake toolchain in Environment; nothing is downloaded.',
        discoveredAt: this.#now()
      }
      this.#discoveries.set(project, discovery)
      return discovery
    }
    if (!existsSync(join(plan.buildDirectory, 'CMakeCache.txt'))) {
      const discovery: CtestDiscovery = {
        project, projectName, state: 'not-configured',
        configurePreset: plan.configurePreset?.name ?? null,
        testPreset: plan.testPreset?.name ?? null,
        generator: plan.generator,
        configuration: plan.configuration,
        buildDirectory: plan.buildDirectoryRel,
        tests: [], labels: [],
        notes: ['Configure this project/preset before CTest can discover tests. No test command was started.'],
        error: 'The selected build directory has not been configured.',
        discoveredAt: this.#now()
      }
      this.#discoveries.set(project, discovery)
      return discovery
    }
    let result: CtestToolResult
    try {
      result = await this.#options.runTool(plan.ctestPath, plan.discoveryArgs, DISCOVERY_TIMEOUT_MS, environment, plan.projectDirectory)
    } catch (error) {
      const discovery: CtestDiscovery = {
        project, projectName, state: 'unavailable',
        configurePreset: plan.configurePreset?.name ?? null,
        testPreset: plan.testPreset?.name ?? null,
        generator: plan.generator,
        configuration: plan.configuration,
        buildDirectory: plan.buildDirectoryRel,
        tests: [], labels: [], notes: [],
        error: clean(error instanceof Error ? error.message : 'CTest discovery could not be started.', 2_000),
        discoveredAt: this.#now()
      }
      this.#discoveries.set(project, discovery)
      return discovery
    }
    const detail = clean([result.stderr.trim(), result.stdout.trim()].filter(Boolean).join('\n'), 1_600)
    if (result.exitCode !== 0) {
      const discovery: CtestDiscovery = {
        project, projectName, state: 'unavailable',
        configurePreset: plan.configurePreset?.name ?? null,
        testPreset: plan.testPreset?.name ?? null,
        generator: plan.generator,
        configuration: plan.configuration,
        buildDirectory: plan.buildDirectoryRel,
        tests: [], labels: [], notes: [],
        error: result.exitCode === null
          ? 'CTest discovery did not complete within 45 seconds.'
          : `CTest discovery exited ${String(result.exitCode)}${detail.length === 0 ? '.' : `: ${detail}`}`,
        discoveredAt: this.#now()
      }
      this.#discoveries.set(project, discovery)
      return discovery
    }
    try {
      const parsed = parseCtestJson(result.stdout, root)
      const discovery: CtestDiscovery = {
        project, projectName, state: 'ready',
        configurePreset: plan.configurePreset?.name ?? null,
        testPreset: plan.testPreset?.name ?? null,
        generator: plan.generator,
        configuration: parsed.configuration ?? plan.configuration,
        buildDirectory: plan.buildDirectoryRel,
        tests: [...parsed.tests],
        labels: [...parsed.labels],
        notes: [
          'Tests, labels and source locations come from CTest --show-only=json-v1.',
          ...(parsed.tests.some((test) => test.disabled) ? ['Disabled tests are shown as skipped from CTest metadata and are never launched.'] : []),
          ...parsed.notes
        ].slice(0, 16),
        error: null,
        discoveredAt: this.#now()
      }
      this.#discoveries.set(project, discovery)
      return discovery
    } catch (error) {
      const discovery: CtestDiscovery = {
        project, projectName, state: 'unavailable',
        configurePreset: plan.configurePreset?.name ?? null,
        testPreset: plan.testPreset?.name ?? null,
        generator: plan.generator,
        configuration: plan.configuration,
        buildDirectory: plan.buildDirectoryRel,
        tests: [], labels: [], notes: [],
        error: error instanceof Error ? clean(error.message, 2_000) : 'CTest metadata could not be parsed.',
        discoveredAt: this.#now()
      }
      this.#discoveries.set(project, discovery)
      return discovery
    }
  }

  async start(project: string, testIds: readonly string[] | null): Promise<CtestRun> {
    const root = this.#root()
    if (this.#current !== null) throw new CtestError('E-CTEST-BUSY', 'A CTest run is already active in this window. Stop it before starting another.')
    const normalized = normaliseProject(project)
    const previous = this.#discoveries.get(normalized)
    if (previous === undefined) throw new CtestError('E-CTEST-NOT-DISCOVERED', 'Discover this project\'s CTest tests before starting a run.')
    // Refresh immediately before execution: inserted/removed tests could otherwise
    // shift the numeric identities and run the wrong tests.
    const fresh = await this.#discoverOne(root, normalized, previous.projectName)
    if (fresh.state !== 'ready') throw new CtestError('E-CTEST-NOT-READY', fresh.error ?? 'This project is not ready for CTest execution.')
    if (this.#disposed || this.#options.getWorkspaceRoot() !== root) throw new CtestError('E-CTEST-WORKSPACE', 'The workspace changed before the CTest run started; nothing was launched.')
    if (previous.project !== fresh.project ||
      previous.configurePreset !== fresh.configurePreset ||
      previous.testPreset !== fresh.testPreset ||
      previous.buildDirectory !== fresh.buildDirectory ||
      previous.configuration !== fresh.configuration ||
      previous.tests.length !== fresh.tests.length ||
      previous.tests.some((test, index) => test.id !== fresh.tests[index]?.id || test.name !== fresh.tests[index]?.name)) {
      throw new CtestError('E-CTEST-STALE', 'The CTest configuration or tests changed since discovery. Refresh the Test Explorer before running; nothing was launched with stale test numbers.')
    }
    const byId = new Map(fresh.tests.map((test) => [test.id, test]))
    const requested = testIds === null ? null : [...new Set(testIds)]
    if (requested !== null) {
      for (const id of requested) {
        if (!byId.has(id)) throw new CtestError('E-CTEST-UNKNOWN-TEST', 'A selected test no longer exists. Refresh the Test Explorer; nothing was launched.')
      }
    }
    const selectedIds = new Set(requested ?? fresh.tests.filter((test) => !test.disabled).map((test) => test.id))
    const selected = fresh.tests.filter((test) => selectedIds.has(test.id) && !test.disabled)
    if (selected.length === 0) {
      throw new CtestError('E-CTEST-NO-RUNNABLE', requested === null
        ? 'This project has no enabled CTest tests to run.'
        : 'The selected tests are disabled in CTest metadata; nothing was launched.')
    }
    const preferences = this.#options.getPreferences(normalized)
    const environment = this.#options.getEnvironment()
    const plan = ctestPlan(root, normalized, previous.projectName, preferences, environment)
    if (plan.ctestPath === null) throw new CtestError('E-CTEST-MISSING', 'CTest is not available in the composed environment.')
    const tempDirectory = mkdtempSync(join(tmpdir(), 'sxclaw-ctest-'))
    const junitPath = join(tempDirectory, 'results.xml')
    const now = this.#now()
    const runnableIds = new Set(selected.map((test) => test.id))
    const cases: CtestCaseRun[] = fresh.tests.map((test) => {
      const selectedHere = runnableIds.has(test.id)
      const unselected = !selectedIds.has(test.id)
      return {
        id: test.id,
        index: test.index,
        name: test.name,
        labels: test.labels,
        source: test.source,
        state: test.disabled ? 'skipped' : selectedHere ? 'pending' : unselected ? 'not-run' : 'cancelled',
        durationMs: null,
        output: '',
        failure: test.disabled ? 'Disabled in CTest metadata; not launched.' : unselected ? 'Not selected for this run.' : null
      }
    })
    const run: CtestRun = {
      id: this.#createId(),
      project: normalized,
      projectName: previous.projectName,
      discoveryAt: fresh.discoveredAt,
      state: 'running',
      startedAt: now,
      finishedAt: null,
      total: selected.length,
      completed: 0,
      currentTest: null,
      cases,
      error: null,
      outputTruncated: false
    }
    const active: ActiveRun = {
      runId: run.id,
      workspace: root,
      plan,
      discovery: fresh,
      selected: new Set(selected.map((test) => test.index)),
      runnable: selected,
      env: environment,
      secretValues: [...(this.#options.getSecretValues?.() ?? [])],
      tempDirectory,
      junitPath,
      run,
      output: '',
      outputTruncated: false,
      managedRunId: null,
      cancelRequested: false,
      timer: null,
      finished: false
    }
    this.#current = active
    this.#emit(run, root)
    void this.#execute(active)
    return run
  }

  async #execute(active: ActiveRun): Promise<void> {
    const include = ctestIncludeSpec([...active.selected])
    const args = [
      ...active.plan.baseRunArgs,
      '-I', include,
      '--output-on-failure',
      '--output-junit', active.junitPath,
      '--no-tests=error'
    ]
    const label = `CTest ${active.plan.projectName}${active.plan.testPreset === null ? '' : ` (${active.plan.testPreset.name})`}`
    try {
      const completion = await this.#options.runManaged({
        label,
        argv: [active.plan.ctestPath ?? 'ctest', ...args],
        cwd: active.plan.project,
        environment: active.env,
        buildDirectory: active.plan.buildDirectoryRel,
        configuration: active.plan.configuration
      }, {
        onStart: (run) => {
          active.managedRunId = run.id
          if (active.cancelRequested) this.#cancelManaged(active)
        },
        onOutput: (chunk) => this.#appendOutput(active, chunk)
      })
      await this.#finish(active, completion)
    } catch (error) {
      await this.#finishFailure(active, error)
    }
  }

  #appendOutput(active: ActiveRun, chunk: string): void {
    if (active.finished) return
    if (active.output.length < TOTAL_OUTPUT_CAP) active.output = (active.output + chunk).slice(0, TOTAL_OUTPUT_CAP)
    if (active.output.length >= TOTAL_OUTPUT_CAP) active.outputTruncated = true
    if (active.timer !== null) return
    active.timer = setTimeout(() => {
      active.timer = null
      this.#emitLive(active)
    }, EMIT_INTERVAL_MS)
  }

  #emitLive(active: ActiveRun): void {
    if (active.finished || this.#current !== active) return
    const consoleResults = parseCtestConsole(active.output)
    const cases = active.run.cases.map((test) => {
      const consoleCase = consoleResults.get(test.index)
      if (consoleCase === undefined || test.state === 'skipped' || test.state === 'not-run') return test
      return {
        ...test,
        state: consoleCase.state,
        durationMs: consoleCase.durationMs ?? test.durationMs,
        output: this.#redact(consoleCase.output)
      }
    })
    let running: string | null = null
    for (const line of active.output.split(/\r?\n/u)) {
      const start = /^\s*Start\s+(\d+):\s*(.*)$/u.exec(line)
      if (start !== null) {
        const index = Number(start[1])
        const candidate = cases.find((test) => test.index === index)
        if (candidate !== undefined && !TERMINAL_CASE_STATES.has(candidate.state)) running = candidate.name
      }
    }
    const runnableIds = new Set(active.runnable.map((test) => test.id))
    const run: CtestRun = {
      ...active.run,
      cases,
      currentTest: running,
      completed: cases.filter((test) => runnableIds.has(test.id) && (test.state === 'passed' || test.state === 'failed' || test.state === 'timed-out' || test.state === 'skipped')).length,
      outputTruncated: active.outputTruncated
    }
    active.run = run
    this.#emit(run, active.workspace)
  }

  async #finish(active: ActiveRun, completion: CtestManagedResult): Promise<void> {
    if (this.#current !== active || active.finished) return
    if (active.timer !== null) { clearTimeout(active.timer); active.timer = null }
    const runOutput = active.output.length > 0 ? active.output : completion.output
    let junit: readonly CtestJunitCase[] | null = null
    let junitError: string | null = null
    try {
      if (existsSync(active.junitPath) && statSync(active.junitPath).isFile()) {
        const size = statSync(active.junitPath).size
        if (size > JUNIT_CAP) throw new Error('CTest JUnit output exceeded the bounded capture.')
        junit = parseCtestJunit(readFileSync(active.junitPath, 'utf8'))
      }
    } catch (error) {
      junitError = error instanceof Error ? error.message : 'CTest JUnit output could not be read.'
    }
    const consoleResults = parseCtestConsole(runOutput)
    let outputTruncated = active.outputTruncated
    const unmatched = new Map<string, CtestJunitCase[]>()
    for (const result of junit ?? []) {
      const queue = unmatched.get(result.name) ?? []
      queue.push(result)
      unmatched.set(result.name, queue)
    }
    const selectedIds = new Set(active.runnable.map((test) => test.id))
    const cases = active.run.cases.map((test) => {
      if (!selectedIds.has(test.id) || test.state === 'skipped') return test
      const queue = unmatched.get(test.name)
      const result = queue?.shift()
      if (result !== undefined) {
        let output = this.#redact(result.output)
        if (output.length > CASE_OUTPUT_CAP) { output = output.slice(-CASE_OUTPUT_CAP); outputTruncated = true }
        return {
          ...test,
          state: result.state,
          durationMs: result.durationMs,
          output,
          failure: result.failure === null ? null : this.#redact(result.failure)
        }
      }
      const consoleCase = consoleResults.get(test.index)
      if (consoleCase !== undefined) {
        let output = this.#redact(consoleCase.output)
        if (output.length > CASE_OUTPUT_CAP) { output = output.slice(-CASE_OUTPUT_CAP); outputTruncated = true }
        return { ...test, state: consoleCase.state, durationMs: consoleCase.durationMs, output, failure: test.failure }
      }
      return test
    })
    const cancelled = active.cancelRequested || completion.run.state === 'stopped' || completion.run.reason === 'stopped'
    const timedOut = completion.run.reason === 'timeout'
    const reconciled = cases.map((test) => {
      if (!selectedIds.has(test.id)) return test
      if (cancelled) {
        if (test.state === 'running' || test.state === 'pending') return { ...test, state: 'cancelled' as const, failure: test.failure ?? 'The CTest run was cancelled.' }
        return test
      }
      if ((test.state === 'pending' || test.state === 'running') && timedOut) return { ...test, state: 'timed-out' as const, failure: 'CTest was stopped by the managed run timeout.' }
      if (test.state === 'pending' || test.state === 'running') return { ...test, state: 'not-run' as const, failure: test.failure ?? 'CTest did not report a result for this test.' }
      return test
    })
    const failedCases = reconciled.filter((test) => selectedIds.has(test.id) && (test.state === 'failed' || test.state === 'timed-out' || test.state === 'not-run'))
    const state: CtestRun['state'] = cancelled
      ? 'cancelled'
      : failedCases.length > 0 || timedOut || (completion.run.state === 'failed' && completion.run.exitCode !== 0)
        ? 'failed'
        : completion.run.state === 'passed' && completion.run.exitCode === 0
          ? 'passed'
          : 'failed'
    const error = cancelled
      ? 'Cancelled by the user.'
      : timedOut
        ? 'CTest exceeded the managed run timeout.'
        : junitError !== null
          ? `CTest finished, but JUnit results could not be read: ${junitError}`
          : state === 'failed' && completion.run.exitCode !== null && completion.run.exitCode !== 0
            ? `CTest exited ${String(completion.run.exitCode)}.`
            : state === 'failed' && completion.run.exitCode === null
              ? `CTest did not complete (${completion.run.reason ?? 'no exit code'}).`
              : state === 'failed'
                ? 'CTest did not report a successful result.'
                : null
    const completed = reconciled.filter((test) => selectedIds.has(test.id) && (test.state === 'passed' || test.state === 'failed' || test.state === 'timed-out' || test.state === 'cancelled' || test.state === 'skipped')).length
    const run: CtestRun = {
      ...active.run,
      state,
      finishedAt: this.#now(),
      completed,
      currentTest: null,
      cases: reconciled,
      error: error === null ? null : this.#redact(clean(error, 2_000)),
      outputTruncated
    }
    await this.#finalize(active, run)
  }

  async #finishFailure(active: ActiveRun, error: unknown): Promise<void> {
    if (this.#current !== active || active.finished) return
    if (active.timer !== null) { clearTimeout(active.timer); active.timer = null }
    const message = error instanceof Error ? error.message : 'CTest could not be started.'
    const cases = active.run.cases.map((test) => test.state === 'pending' || test.state === 'running'
      ? { ...test, state: 'not-run' as const, failure: active.cancelRequested ? 'The CTest run was cancelled.' : 'CTest did not start this test.' }
      : test)
    await this.#finalize(active, {
      ...active.run,
      state: active.cancelRequested ? 'cancelled' : 'failed',
      finishedAt: this.#now(),
      completed: 0,
      currentTest: null,
      cases,
      error: this.#redact(clean(message, 2_000))
    })
  }

  async #finalize(active: ActiveRun, run: CtestRun): Promise<void> {
    active.finished = true
    active.run = run
    this.#current = null
    try { rmSync(active.tempDirectory, { recursive: true, force: true }) } catch { /* best-effort temp cleanup */ }
    if (!this.#disposed && this.#options.getWorkspaceRoot() === active.workspace) {
      this.#runs.set(active.plan.project, run)
      this.#emit(run, active.workspace)
    }
  }

  #cancelManaged(active: ActiveRun): void {
    active.cancelRequested = true
    if (active.managedRunId === null) return
    try { this.#options.stopManaged(active.managedRunId) } catch { /* already finished */ }
  }

  cancel(): boolean {
    this.#syncWorkspace()
    if (this.#current === null) return false
    this.#cancelManaged(this.#current)
    return true
  }

  dispose(): void {
    this.#disposed = true
    this.#discardActive()
  }
}
