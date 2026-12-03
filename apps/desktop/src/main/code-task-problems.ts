/**
 * Bounded problem-matcher subset for task output.
 *
 * Only four published shapes are parsed: TypeScript (`$tsc`/`$tsc-watch`), GCC
 * and ESLint's stylish reporter. Workspace JSON cannot supply a regular
 * expression here, so a task cannot hand the app a catastrophic pattern. Every
 * path is normalised and confined to the workspace before it reaches the
 * Problems panel; diagnostics outside the workspace are dropped.
 */

import { isAbsolute, relative, resolve } from 'node:path'
import type { CodeTaskDiagnostic } from '@openassist/shared-contracts'
import type { TaskProblemMatcher } from './vscode-tasks'

const MAX_DIAGNOSTICS = 200
const MAX_MESSAGE = 500

const normalisePath = (raw: string, root: string, cwd = root): string | null => {
  let value = raw.trim().replace(/^["']|["']$/gu, '').replace(/\\/gu, '/')
  if (value.length === 0 || value.length > 2_048) return null
  // TypeScript sometimes prefixes output with a drive letter plus slash; resolve
  // both absolute and workspace-relative forms through the same confinement.
  const absolute = isAbsolute(value) || /^[A-Za-z]:\//u.test(value) ? resolve(value) : resolve(cwd, value)
  const inside = relative(resolve(root), absolute)
  if (inside.length === 0 || inside.startsWith('..') || isAbsolute(inside)) return null
  return inside.replace(/\\/gu, '/')
}

const pushDiagnostic = (
  out: CodeTaskDiagnostic[],
  taskId: string,
  path: string | null,
  line: number,
  column: number,
  severity: 'error' | 'warning' | 'info',
  message: string
): void => {
  if (path === null || out.length >= MAX_DIAGNOSTICS) return
  const cleanMessage = message.trim().slice(0, MAX_MESSAGE)
  if (cleanMessage.length === 0) return
  const duplicate = out.some((entry) =>
    entry.path === path && entry.line === line && entry.column === column && entry.message === cleanMessage
  )
  if (duplicate) return
  out.push({
    taskId,
    path,
    line: Number.isInteger(line) && line > 0 ? line : 1,
    column: Number.isInteger(column) && column > 0 ? column : 1,
    severity,
    message: cleanMessage
  })
}

const severityOf = (raw: string): 'error' | 'warning' | 'info' =>
  raw.endsWith('error') ? 'error' : raw === 'warning' || raw === 'warn' ? 'warning' : 'info'

/** Parse the task's bounded output for the declared matcher. */
export const parseTaskDiagnostics = (
  output: string,
  matcher: TaskProblemMatcher | null,
  taskId: string,
  root: string,
  cwd = root
): CodeTaskDiagnostic[] => {
  if (matcher === null) return []
  const diagnostics: CodeTaskDiagnostic[] = []
  const lines = output.split(/\r?\n/u)
  if (matcher === 'eslint-stylish') {
    let currentFile: string | null = null
    for (const line of lines) {
      if (line.trim().length === 0) continue
      // A file header is a non-indented line that is not itself a diagnostic.
      if (!/^\s/u.test(line) && !/^\d+:\d+/u.test(line)) {
        currentFile = normalisePath(line, root)
        continue
      }
      const match = /^\s*(\d+):(\d+)\s+(error|warning)\s+(.+?)(?:\s{2,}([^\s].*))?$/u.exec(line)
      if (match === null) continue
      pushDiagnostic(
        diagnostics,
        taskId,
        currentFile,
        Number(match[1]),
        Number(match[2]),
        severityOf(match[3] ?? 'error'),
        match[4] ?? ''
      )
    }
    return diagnostics
  }

  for (const line of lines) {
    if (diagnostics.length >= MAX_DIAGNOSTICS) break
    if (matcher === 'tsc') {
      // `file(line,col): error TS1234: message` or `file:line:col - error TS1234: message`.
      const paren = /^(.+?)\((\d+),(\d+)\):\s+(error|warning|info)\s+TS\d+:\s+(.+)$/u.exec(line)
      if (paren !== null) {
        pushDiagnostic(
          diagnostics,
          taskId,
          normalisePath(paren[1] ?? '', root),
          Number(paren[2]),
          Number(paren[3]),
          severityOf(paren[4] ?? 'error'),
          paren[5] ?? ''
        )
        continue
      }
      const colon = /^(.+?):(\d+):(\d+)\s+-\s+(error|warning|info)\s+TS\d+:\s+(.+)$/u.exec(line)
      if (colon !== null) {
        pushDiagnostic(
          diagnostics,
          taskId,
          normalisePath(colon[1] ?? '', root),
          Number(colon[2]),
          Number(colon[3]),
          severityOf(colon[4] ?? 'error'),
          colon[5] ?? ''
        )
      }
      continue
    }
    // GCC/Clang: `file:line:col: error: message`.
    const gcc = /^(.+?):(\d+)(?::(\d+))?:\s+(fatal error|error|warning|note):\s+(.+)$/u.exec(line)
      ?? /^\s*(?:\d+>)?(.+?)\((\d+)(?:,(\d+))?\)\s*:\s*(fatal error|error|warning)\s+([A-Z]+\d+\s*:.*)$/u.exec(line)
    if (gcc !== null) {
      pushDiagnostic(
        diagnostics,
        taskId,
        normalisePath(gcc[1] ?? '', root, cwd),
        Number(gcc[2]),
        Number(gcc[3]),
        severityOf(gcc[4] ?? 'error'),
        gcc[5] ?? ''
      )
    }
  }
  return diagnostics
}
