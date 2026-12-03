/**
 * Session N — bounded `.vscode/tasks.json` reader with real dependency semantics.
 *
 * Supported, reviewed subset:
 *   - `type: "process"`: an executable plus a static argv array, run by the
 *     existing managed task runner. No shell command is ever built or joined.
 *   - `type: "shell"`: a single reviewed command line. It is loaded for display
 *     and graph purposes but the runner refuses it unless the user explicitly
 *     approves that exact command for that run.
 *   - `dependsOn` (label array or one label), `dependsOrder: "sequence"`.
 *     Missing dependencies, duplicate labels and cycles are refused before any
 *     process starts.
 *   - `isBackground` with a literal readiness marker derived from `$tsc-watch`
 *     or a `problemMatcher.background.endsPattern` that contains no regex
 *     metacharacters. A background task without a supported marker may run on
 *     its own, but it can never satisfy a dependency.
 *   - `problemMatcher`: `$tsc`, `$tsc-watch`, `$gcc`, `$eslint-stylish`.
 *     Arbitrary matcher objects/regular expressions are not executed.
 *
 * Everything else is skipped with a named reason rather than silently acquiring
 * behaviour. The parser never spawns a process.
 */

import { basename, isAbsolute, relative, resolve } from 'node:path'
import { parseJsoncLoose } from './extension-jsonc'

export type TaskProblemMatcher = 'tsc' | 'gcc' | 'eslint-stylish'

export interface VscodeProcessTask {
  readonly id: string
  /** Raw tasks.json label, used by launch.json `preLaunchTask`. */
  readonly sourceLabel: string
  readonly label: string
  readonly argv: readonly string[]
  readonly cwd: string | undefined
  readonly env: Readonly<Record<string, string>>
  readonly dependsOn: readonly string[]
  readonly dependsOrder: 'sequence' | 'parallel'
  readonly isBackground: boolean
  readonly readinessMarker: string | null
  readonly matcher: TaskProblemMatcher | null
  readonly shell: boolean
  readonly shellCommand: string | null
}

export interface VscodeTaskSkip {
  readonly label: string
  readonly reason: string
}

export interface VscodeTaskParseResult {
  readonly tasks: readonly VscodeProcessTask[]
  readonly skipped: readonly VscodeTaskSkip[]
}

const MAX_TASKS = 64
const MAX_ARGS = 32
const MAX_ENV = 50
const MAX_DEPS = 16
const ALLOWED_VARIABLES = /^\$\{(workspaceFolder|workspaceFolderBasename)\}$/u
const TSC_WATCH_MARKER = 'Watching for file changes.'
const MATCHER_NAMES: Readonly<Record<string, TaskProblemMatcher>> = {
  '$tsc': 'tsc',
  '$tsc-watch': 'tsc',
  '$gcc': 'gcc',
  '$eslint-stylish': 'eslint-stylish'
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const substituted = (
  value: string,
  root: string
): { value: string } | { reason: string } => {
  const context: Record<string, string> = {
    workspaceFolder: root.replace(/\\/gu, '/'),
    workspaceFolderBasename: basename(root)
  }
  let next = value
  for (const [name, replacement] of Object.entries(context)) {
    next = next.split(`\${${name}}`).join(replacement)
  }
  const variable = /\$\{([^}]+)\}/u.exec(next)
  if (variable !== null) {
    const full = variable[0]
    if (!ALLOWED_VARIABLES.test(full)) {
      return { reason: `Variable ${full} is not supported by this build.` }
    }
  }
  if (next.includes('${')) return { reason: 'An unresolved task variable was refused.' }
  return { value: next }
}

const workspaceCwd = (value: unknown, root: string): { cwd: string | undefined } | { reason: string } => {
  if (value === undefined) return { cwd: undefined }
  if (typeof value !== 'string' || value.length === 0 || value.length > 1_024) {
    return { reason: 'options.cwd must be a workspace-relative path.' }
  }
  const expanded = substituted(value, root)
  if ('reason' in expanded) return expanded
  const absolute = isAbsolute(expanded.value) ? resolve(expanded.value) : resolve(root, expanded.value)
  const inside = relative(resolve(root), absolute)
  if (inside.length === 0) return { cwd: undefined }
  if (inside.startsWith('..') || isAbsolute(inside)) return { reason: 'options.cwd resolves outside the workspace.' }
  return { cwd: inside.replace(/\\/gu, '/') }
}

/**
 * A readiness marker must be a literal fragment. Anchors and escaped slashes
 * are the only pattern syntax accepted; anything that needs a regex engine is
 * refused so workspace JSON cannot hand the app a catastrophic expression.
 */
export const literalReadinessMarker = (pattern: unknown): string | null => {
  if (typeof pattern !== 'string') return null
  let value = pattern.trim()
  if (value.length === 0 || value.length > 160) return null
  if (value.startsWith('^')) value = value.slice(1)
  if (value.endsWith('$')) value = value.slice(0, -1)
  value = value.replace(/\\\//gu, '/')
  if (/[\\()[\]{}*+?|]/u.test(value)) return null
  if (value.length < 3) return null
  return value
}

const matcherFromEntry = (value: unknown): { matcher: TaskProblemMatcher | null; readinessMarker: string | null } => {
  if (typeof value === 'string') {
    const matcher = MATCHER_NAMES[value]
    return {
      matcher: matcher ?? null,
      readinessMarker: value === '$tsc-watch' ? TSC_WATCH_MARKER : null
    }
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      const parsed = matcherFromEntry(entry)
      if (parsed.matcher !== null || parsed.readinessMarker !== null) return parsed
    }
    return { matcher: null, readinessMarker: null }
  }
  if (isRecord(value)) {
    const background = value['background']
    if (isRecord(background)) {
      return {
        matcher: null,
        readinessMarker: literalReadinessMarker(background['endsPattern'])
      }
    }
    const name = value['base']
    if (typeof name === 'string') return matcherFromEntry(name)
  }
  return { matcher: null, readinessMarker: null }
}

interface Candidate {
  readonly label: string
  readonly type: 'process' | 'shell'
  readonly argv: readonly string[]
  readonly shellCommand: string | null
  readonly cwd: string | undefined
  readonly env: Readonly<Record<string, string>>
  readonly deps: readonly string[]
  readonly dependsOrder: 'sequence' | 'parallel'
  readonly isBackground: boolean
  readonly readinessMarker: string | null
  readonly matcher: TaskProblemMatcher | null
}

interface Rejected {
  readonly label: string
  readonly reason: string
}

const dependencyLabels = (value: unknown): { labels: readonly string[] } | { reason: string } => {
  if (value === undefined) return { labels: [] }
  const entries = Array.isArray(value) ? value : [value]
  if (entries.length > MAX_DEPS) return { reason: `dependsOn has more than ${MAX_DEPS} entries.` }
  const labels: string[] = []
  for (const entry of entries) {
    if (typeof entry !== 'string' || entry.trim().length === 0 || entry.length > 120) {
      return { reason: 'dependsOn must contain task labels (strings).' }
    }
    const label = entry.trim()
    if (!labels.includes(label)) labels.push(label)
  }
  return { labels }
}

const parseCandidate = (entry: Record<string, unknown>, root: string): Candidate | Rejected => {
  const label = typeof entry['label'] === 'string' && entry['label'].trim().length > 0
    ? entry['label'].trim().slice(0, 120)
    : '(unnamed)'
  if (entry['windows'] !== undefined || entry['linux'] !== undefined || entry['osx'] !== undefined) {
    return { label, reason: 'Platform-specific task overrides are not supported.' }
  }
  const type = entry['type']
  if (type !== 'process' && type !== 'shell') {
    return { label, reason: `Only "process" and reviewed "shell" tasks are supported (got ${String(type)}).` }
  }
  if (typeof entry['command'] !== 'string' || entry['command'].trim().length === 0) {
    return { label, reason: 'A task needs a command.' }
  }
  if (entry['command'].length > (type === 'shell' ? 4_000 : 400)) {
    return { label, reason: `The command exceeds the ${type === 'shell' ? '4,000' : '400'} character limit.` }
  }
  const command = substituted(entry['command'], root)
  if ('reason' in command) return { label, reason: command.reason }
  if (command.value.includes('\0')) return { label, reason: 'The command contains an invalid character.' }
  const dependency = dependencyLabels(entry['dependsOn'])
  if ('reason' in dependency) return { label, reason: dependency.reason }
  const order = entry['dependsOrder']
  if (order !== undefined && order !== 'sequence' && order !== 'parallel') {
    return { label, reason: 'dependsOrder must be "sequence" or "parallel".' }
  }
  const options = isRecord(entry['options']) ? entry['options'] : {}
  const cwd = workspaceCwd(options['cwd'], root)
  if ('reason' in cwd) return { label, reason: cwd.reason }
  const env: Record<string, string> = {}
  if (options['env'] !== undefined) {
    if (!isRecord(options['env'])) return { label, reason: 'options.env must be an object.' }
    const entries = Object.entries(options['env'])
    if (entries.length > MAX_ENV) return { label, reason: `options.env has more than ${MAX_ENV} entries.` }
    for (const [key, raw] of entries) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,80}$/u.test(key) || typeof raw !== 'string' || raw.length > 4_000) {
        return { label, reason: `Environment variable "${key}" is invalid.` }
      }
      if (key.toUpperCase().startsWith('SXCLAW_TOOL_EXECUTABLE_')) return { label, reason: 'Toolchain executable selection is main-owned and cannot be set by task metadata.' }
      if (raw.includes('\0')) return { label, reason: `Environment variable "${key}" contains an invalid character.` }
      const expanded = substituted(raw, root)
      if ('reason' in expanded) return { label, reason: expanded.reason }
      env[key] = expanded.value
    }
  }
  const parsedMatcher = matcherFromEntry(entry['problemMatcher'])
  const isBackground = entry['isBackground'] === true
  if (type === 'shell') {
    if (entry['args'] !== undefined) {
      return { label, reason: 'Shell tasks with args are not supported; put the full command in "command".' }
    }
    return {
      label,
      type,
      argv: [command.value],
      shellCommand: command.value,
      cwd: cwd.cwd,
      env,
      deps: dependency.labels,
      dependsOrder: order === 'sequence' ? 'sequence' : 'parallel',
      isBackground,
      readinessMarker: parsedMatcher.readinessMarker,
      matcher: parsedMatcher.matcher
    }
  }
  const args: string[] = []
  if (entry['args'] !== undefined) {
    if (!Array.isArray(entry['args']) || entry['args'].length > MAX_ARGS || entry['args'].some((arg) => typeof arg !== 'string' || arg.length > 400)) {
      return { label, reason: `args must be an array of strings (max ${MAX_ARGS}, each max 400 characters).` }
    }
    for (const raw of entry['args'] as string[]) {
      const expanded = substituted(raw, root)
      if ('reason' in expanded) return { label, reason: expanded.reason }
      if (expanded.value.includes('\0')) return { label, reason: 'An argument contains an invalid character.' }
      args.push(expanded.value)
    }
  }
  return {
    label,
    type,
    argv: [command.value, ...args],
    shellCommand: null,
    cwd: cwd.cwd,
    env,
    deps: dependency.labels,
    dependsOrder: order === 'sequence' ? 'sequence' : 'parallel',
    isBackground,
    readinessMarker: parsedMatcher.readinessMarker,
    matcher: parsedMatcher.matcher
  }
}

const slug = (label: string): string =>
  label.replace(/[^A-Za-z0-9._-]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 100) || 'task'

/** Removes candidates that depend (transitively) on a label that is not present. */
const dropMissingDependencies = (
  candidates: Map<string, Candidate>,
  skipped: Rejected[]
): void => {
  let changed = true
  while (changed) {
    changed = false
    const unavailable = new Set(skipped.map((entry) => entry.label))
    for (const [label, candidate] of [...candidates.entries()]) {
      for (const dependency of candidate.deps) {
        // A qualified `task:<id>` reference targets a SXCLAW-discovered task from
        // another source; MAIN resolves it against the full detected list.
        if (dependency.startsWith('task:')) continue
        if (candidates.has(dependency)) continue
        candidates.delete(label)
        skipped.push({
          label,
          reason: unavailable.has(dependency)
            ? `Dependency "${dependency}" is not available (its task was refused).`
            : `Dependency "${dependency}" was not found in tasks.json.`
        })
        unavailable.add(label)
        changed = true
        break
      }
    }
  }
}

/** Returns the cycle path for the first cycle found, or null. */
const findCycle = (candidates: Map<string, Candidate>): string[] | null => {
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const stack: string[] = []
  const visit = (label: string): string[] | null => {
    if (visiting.has(label)) {
      const index = stack.indexOf(label)
      return [...stack.slice(index), label]
    }
    if (visited.has(label)) return null
    visiting.add(label)
    stack.push(label)
    for (const dependency of candidates.get(label)?.deps ?? []) {
      if (!candidates.has(dependency)) continue
      const cycle = visit(dependency)
      if (cycle !== null) return cycle
    }
    stack.pop()
    visiting.delete(label)
    visited.add(label)
    return null
  }
  for (const label of candidates.keys()) {
    const cycle = visit(label)
    if (cycle !== null) return cycle
  }
  return null
}

export const parseVscodeTasks = (text: string, root: string): VscodeTaskParseResult => {
  const parsed = parseJsoncLoose(text)
  if (!isRecord(parsed)) return { tasks: [], skipped: [{ label: 'tasks.json', reason: 'The file is not a JSONC object.' }] }
  const version = parsed['version']
  if (version !== '2.0.0' && version !== 2) {
    return { tasks: [], skipped: [{ label: 'tasks.json', reason: 'Only tasks.json version 2.0.0 is supported.' }] }
  }
  if (!Array.isArray(parsed['tasks'])) return { tasks: [], skipped: [{ label: 'tasks.json', reason: 'The tasks array is missing.' }] }

  const candidates = new Map<string, Candidate>()
  const skipped: Rejected[] = []
  const labelCounts = new Map<string, number>()
  for (const entry of parsed['tasks'].slice(0, MAX_TASKS)) {
    if (!isRecord(entry)) {
      skipped.push({ label: '(unnamed)', reason: 'A task entry is not an object.' })
      continue
    }
    const label = typeof entry['label'] === 'string' && entry['label'].trim().length > 0
      ? entry['label'].trim().slice(0, 120)
      : '(unnamed)'
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1)
  }

  for (const entry of parsed['tasks'].slice(0, MAX_TASKS)) {
    if (!isRecord(entry)) continue
    const rawLabel = typeof entry['label'] === 'string' && entry['label'].trim().length > 0
      ? entry['label'].trim().slice(0, 120)
      : '(unnamed)'
    if ((labelCounts.get(rawLabel) ?? 0) > 1) {
      if (!skipped.some((item) => item.label === rawLabel && item.reason.startsWith('Duplicate'))) {
        skipped.push({
          label: rawLabel,
          reason: `Duplicate task label "${rawLabel}"; task labels must be unique.`
        })
      }
      continue
    }
    const parsedTask = parseCandidate(entry, root)
    if ('reason' in parsedTask) {
      skipped.push(parsedTask)
      continue
    }
    candidates.set(parsedTask.label, parsedTask)
  }

  // Missing dependencies first, then cycles; removing cycle members can create a
  // new missing-dependency refusal, so repeat until the graph is stable.
  for (;;) {
    dropMissingDependencies(candidates, skipped)
    const cycle = findCycle(candidates)
    if (cycle === null) break
    const path = cycle.join(' -> ')
    for (const label of new Set(cycle)) {
      candidates.delete(label)
      skipped.push({ label, reason: `Dependency cycle refused before execution: ${path}` })
    }
  }

  const ids = new Map<string, string>()
  const used = new Set<string>()
  for (const label of candidates.keys()) {
    let id = `vscode:${slug(label)}`.slice(0, 120)
    if (used.has(id)) {
      let suffix = 2
      while (used.has(`${id}-${suffix}`.slice(0, 120))) suffix += 1
      id = `${id}-${suffix}`.slice(0, 120)
    }
    used.add(id)
    ids.set(label, id)
  }

  const tasks: VscodeProcessTask[] = []
  for (const candidate of candidates.values()) {
    const dependsOn = candidate.deps
      .map((label) => label.startsWith('task:') ? label.slice('task:'.length).slice(0, 120) : ids.get(label))
      .filter((id): id is string => id !== undefined && id.length > 0)
    tasks.push({
      id: ids.get(candidate.label) as string,
      sourceLabel: candidate.label,
      label: `[tasks.json] ${candidate.label}`.slice(0, 120),
      argv: candidate.argv,
      cwd: candidate.cwd,
      env: candidate.env,
      dependsOn,
      dependsOrder: candidate.dependsOrder,
      isBackground: candidate.isBackground,
      readinessMarker: candidate.readinessMarker,
      matcher: candidate.matcher,
      shell: candidate.type === 'shell',
      shellCommand: candidate.shellCommand
    })
  }
  return { tasks, skipped }
}
