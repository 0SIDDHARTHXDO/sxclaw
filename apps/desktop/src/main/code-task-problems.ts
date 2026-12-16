/**
 * Bounded problem-matcher subset for task output.
 *
 * The supported formats are TypeScript, GCC/Clang, MSBuild
 * and ESLint's stylish reporter. Workspace JSON cannot supply a regular
 * expression here, so a task cannot hand the app a catastrophic pattern. Every
 * path is normalised and confined to the workspace before it reaches the
 * Problems panel; diagnostics outside the workspace are dropped.
 */

import { dirname, isAbsolute, relative, resolve } from 'node:path'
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
    // NuGet reports most restore errors on the project without a line
    // number. Keep the package code, and never link outside this workspace.
    if (/^(?:nuget|dotnet|msbuild):/u.test(taskId)) {
      const issue = /^\s*(?:\d+>)?(.{1,2048}?\.(?:cs|fs|vb|vcx)proj)\s*:\s*(error|warning)\s+(NU\d{4})\s*:\s*(.+)$/iu.exec(line)
      if (issue) {
        const hint = issue[3] === 'NU1004'
          ? 'Restore the approved project versions or review the changes and refresh packages.lock.json before retrying locked restore. '
          : ''
        pushDiagnostic(diagnostics, taskId, normalisePath(issue[1]!, root, cwd), 1, 1,
          severityOf(issue[2]!.toLowerCase()), issue[3] + ': ' + hint + issue[4])
        continue
      }
    }
    // GCC/Clang: `file:line:col: error: message`.
    const gcc = /^(.+?):(\d+)(?::(\d+))?:\s+(fatal error|error|warning|note):\s+(.+)$/u.exec(line)
      ?? /^\s*(?:\d+>)?(.+?)\((\d+)(?:,(\d+))?\)\s*:\s*(fatal error|error|warning)\s+([A-Z]+\d+\s*:.*)$/u.exec(line)
    if (gcc !== null) {
      // MSBuild may report a project-relative filename even when invoked
      // on a parent solution. Use its trailing project path only if confined.
      const message = gcc[5] ?? ''
      const owner = /\s\[([^\]\r\n]{1,2048}\.(?:vcx|cs|fs|vb)proj)(?:::[^\]]*)?\]\s*$/iu.exec(message)
      const project = owner?.[1] ? normalisePath(owner[1], root, cwd) : null
      if (owner && !project) continue
      // The tracker reports MSB8029 at a toolchain .targets file outside
      // the workspace. Route the fix to the affected project instead.
      if (project && /^MSB8029\s*:/u.test(message) && gcc[4] === 'warning') {
        pushDiagnostic(diagnostics, taskId, project, 1, 1, 'warning',
          'MSB8029: Incremental builds may reuse an old executable. Move the project or its output and intermediate folders outside Windows Temp, then clean and rebuild.')
        continue
      }
      const base = project ? dirname(resolve(root, project)) : cwd
      pushDiagnostic(
        diagnostics,
        taskId,
        normalisePath(gcc[1] ?? '', root, base),
        Number(gcc[2]),
        Number(gcc[3]),
        severityOf(gcc[4] ?? 'error'),
        owner ? message.slice(0, owner.index) : message
      )
    }
  }
  return diagnostics
}
