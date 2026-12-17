/**
 * Renderer-side projection of a task dependency graph.
 *
 * Used only to show the user exactly which shell commands the runner will
 * execute before they approve a shell-backed run. The authoritative validation
 * (missing labels, cycles) stays in MAIN; this walk is cycle-safe so a stale
 * renderer snapshot cannot hang the UI.
 */

import type { CodeTask } from '@openassist/shared-contracts'

export interface ShellTaskCommand {
  readonly taskId: string
  readonly label: string
  readonly command: string
}

export function taskSummaryIndex(tasks: readonly CodeTask[]) {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const summaries = new Map<string, { ordered: CodeTask[]; commands: ShellTaskCommand[] }>()
  for (const task of tasks) {
    const seen = new Set<string>()
    const ordered: CodeTask[] = []
    const commands: ShellTaskCommand[] = []
    const visit = (id: string): void => {
      if (seen.has(id)) return
      seen.add(id)
      const item = byId.get(id)
      if (!item) return
      if (item.shell && item.shellCommand !== undefined) {
        commands.push({ taskId: id, label: item.label, command: item.shellCommand })
      }
      for (const child of item.dependsOn ?? []) visit(child)
      ordered.push(item)
    }
    visit(task.id)
    summaries.set(task.id, { ordered, commands })
  }
  return summaries
}

export const shellCommandsForTask = (taskId: string, tasks: readonly CodeTask[]): readonly ShellTaskCommand[] =>
  taskSummaryIndex(tasks).get(taskId)?.commands ?? []

export const dependencyCount = (taskId: string, tasks: readonly CodeTask[]): number =>
  Math.max(0, (taskSummaryIndex(tasks).get(taskId)?.ordered.length ?? 1) - 1)
