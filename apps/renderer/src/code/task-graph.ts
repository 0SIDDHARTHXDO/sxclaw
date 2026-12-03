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

export const shellCommandsForTask = (
  taskId: string,
  tasks: readonly CodeTask[]
): readonly ShellTaskCommand[] => {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const seen = new Set<string>()
  const commands: ShellTaskCommand[] = []
  const visit = (id: string): void => {
    if (seen.has(id)) return
    seen.add(id)
    const task = byId.get(id)
    if (task === undefined) return
    if (task.shell === true && task.shellCommand !== undefined) {
      commands.push({ taskId: task.id, label: task.label, command: task.shellCommand })
    }
    for (const dependency of task.dependsOn ?? []) visit(dependency)
  }
  visit(taskId)
  return commands
}

export const dependencyCount = (taskId: string, tasks: readonly CodeTask[]): number => {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const seen = new Set<string>()
  const visit = (id: string): void => {
    if (seen.has(id)) return
    seen.add(id)
    for (const dependency of byId.get(id)?.dependsOn ?? []) visit(dependency)
  }
  visit(taskId)
  seen.delete(taskId)
  return seen.size
}
