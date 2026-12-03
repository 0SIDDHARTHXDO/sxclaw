/**
 * Test Explorer discovery (Master PRD TST-001/002) — what SXCLAW can honestly say about
 * the tests in front of it.
 *
 * Two real sources are combined:
 *  1. the DETECTED projects (`project-detection`), and
 *  2. the MANAGED TASKS the task service really produced (`cargo test`, `npm run test`, …).
 *
 * A suite is offered only with a real task to run. Test FILE names are discovered from
 * the filesystem; per-test cases are NOT invented — runners whose machine-readable output
 * is not parsed here are labelled as suite-level results. Zero discovered files is shown
 * as zero, never as a pass.
 */

import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ProjectDescriptor, ProjectKind } from './project-detection'

export interface TaskForTests {
  readonly id: string
  readonly commandPreview: string
  readonly source: string
  readonly cwd?: string | undefined
}

export interface TestSuite {
  readonly id: string
  readonly label: string
  readonly projectKind: ProjectKind
  readonly root: string
  /** The managed task that runs this suite, or null when only files were found. */
  readonly taskId: string | null
  readonly commandPreview: string | null
  readonly files: readonly string[]
  /** Honest reason the suite cannot run, or null when it can. */
  readonly note: 'no-test-task' | 'no-test-files' | null
}

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'target', 'out', 'bin', 'obj', '.venv', 'venv',
  'vendor', '.next', '.nuxt', 'coverage', '__pycache__', '.dart_tool'
])
const MAX_FILES = 50
const MAX_DEPTH = 4

const matchesKind = (kind: ProjectKind, relative: string): boolean => {
  const lower = relative.toLowerCase()
  const slash = `/${lower}`
  switch (kind) {
    case 'node':
      return /\.(test|spec)\.(js|jsx|ts|tsx|mjs|cjs)$/u.test(lower) || lower.includes('__tests__/')
    case 'python':
      return /(^|\/)test_[^/]+\.py$/u.test(lower) || /(^|\/)[^/]+_test\.py$/u.test(lower)
    case 'go':
      return lower.endsWith('_test.go')
    case 'rust':
      return slash.includes('/tests/') && lower.endsWith('.rs')
    case 'java':
    case 'android':
      return slash.includes('/src/test/') && /\.(java|kt)$/u.test(lower)
    case 'flutter':
    case 'dart':
      return /(^|\/)test\/.*_test\.dart$/u.test(lower)
    case 'csharp':
      return lower.endsWith('.cs') && (slash.includes('/tests/') || /\btests?\.cs$/u.test(lower))
    case 'c':
    case 'cpp':
      return /(^|\/)[^/]*test[^/]*\.(c|cc|cpp|cxx)$/u.test(lower)
    default:
      return false
  }
}

const collectFiles = (absoluteRoot: string, kind: ProjectKind): string[] => {
  const found: string[] = []
  const walk = (directory: string, relative: string, depth: number): void => {
    if (depth > MAX_DEPTH || found.length >= MAX_FILES) return
    let entries: string[]
    try {
      entries = readdirSync(directory)
    } catch {
      return
    }
    for (const entry of entries) {
      if (found.length >= MAX_FILES) return
      if (SKIP_DIRS.has(entry)) continue
      const childRelative = relative.length === 0 ? entry : `${relative}/${entry}`
      const childAbsolute = join(directory, entry)
      let info
      try {
        info = statSync(childAbsolute)
      } catch {
        continue
      }
      if (info.isDirectory()) walk(childAbsolute, childRelative, depth + 1)
      else if (matchesKind(kind, childRelative)) found.push(childRelative)
    }
  }
  walk(absoluteRoot, '', 0)
  return found.sort()
}

const expectedTask = (kind: ProjectKind, task: TaskForTests): boolean => {
  const command = task.commandPreview.trim()
  switch (kind) {
    case 'node':
      return task.source === 'package.json' && /^npm run (test|tests|.*[:\-]test.*|test:.*)$/u.test(command)
    case 'python':
      return task.source === 'python' && /^python\s+-m\s+pytest\b/u.test(command)
    case 'rust':
      return task.source === 'cargo' && /^cargo\s+test\b/u.test(command)
    case 'go':
      return task.source === 'go' && /^go\s+test\b/u.test(command)
    case 'java':
      return (task.source === 'maven' && /^mvn\s+test\b/u.test(command)) || (task.source === 'gradle' && /\btest$/u.test(command))
    case 'android':
      return task.source === 'gradle' && /\btest$/u.test(command)
    case 'flutter':
      return task.source === 'flutter' && /^flutter\s+test\b/u.test(command)
    case 'cpp':
    case 'c':
      return task.source === 'cmake' && /^ctest\b/u.test(command)
    case 'csharp':
      return task.source === 'dotnet' && /^dotnet\s+test\b/u.test(command)
    default:
      return false
  }
}

const normalizeCwd = (value: string | undefined): string =>
  (value ?? '').replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/\/+$/u, '')

/** One suite per (project, matching test task). Files are discovered independently. */
export function discoverTestSuites(
  workspaceRoot: string,
  projects: readonly ProjectDescriptor[],
  tasks: readonly TaskForTests[]
): TestSuite[] {
  const suites: TestSuite[] = []
  for (const project of projects) {
    const root = normalizeCwd(project.root)
    const absoluteRoot = root.length === 0 ? workspaceRoot : join(workspaceRoot, ...root.split('/'))
    const files = collectFiles(absoluteRoot, project.kind)
    const matching = tasks.filter((task) => normalizeCwd(task.cwd) === root && expectedTask(project.kind, task))
    if (matching.length === 0) {
      // Only report a file-only suite when there is something to report.
      if (files.length === 0) continue
      suites.push({
        id: `test:${project.kind}@${root}`.slice(0, 120),
        label: `${project.kind} tests`,
        projectKind: project.kind,
        root,
        taskId: null,
        commandPreview: null,
        files,
        note: 'no-test-task'
      })
      continue
    }
    for (const task of matching) {
      suites.push({
        id: `test:${task.id}`.slice(0, 120),
        label: task.commandPreview,
        projectKind: project.kind,
        root,
        taskId: task.id,
        commandPreview: task.commandPreview,
        files,
        note: files.length === 0 ? 'no-test-files' : null
      })
    }
  }
  return suites.sort((left, right) => left.label.localeCompare(right.label))
}
