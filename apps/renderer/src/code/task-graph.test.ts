import { describe, expect, it } from 'vitest'
import type { CodeTask } from '@openassist/shared-contracts'
import { dependencyCount, shellCommandsForTask } from './task-graph'

const task = (overrides: Partial<CodeTask> & Pick<CodeTask, 'id' | 'label'>): CodeTask => ({
  argv: ['node'],
  commandPreview: 'node',
  source: 'vscode',
  ...overrides
})

describe('task-graph', () => {
  it('collects every shell command in a dependency graph and counts prerequisites', () => {
    const tasks: CodeTask[] = [
      task({ id: 'vscode:shell', label: 'Shell', shell: true, shellCommand: 'echo hi' }),
      task({ id: 'vscode:middle', label: 'Middle', dependsOn: ['vscode:shell'], dependsOrder: 'sequence' }),
      task({ id: 'vscode:root', label: 'Root', dependsOn: ['vscode:middle'] })
    ]
    expect(shellCommandsForTask('vscode:root', tasks)).toEqual([
      { taskId: 'vscode:shell', label: 'Shell', command: 'echo hi' }
    ])
    expect(dependencyCount('vscode:root', tasks)).toBe(2)
    expect(shellCommandsForTask('vscode:middle', tasks)).toHaveLength(1)
  })

  it('is cycle-safe for a stale renderer snapshot', () => {
    const tasks: CodeTask[] = [
      task({ id: 'a', label: 'A', dependsOn: ['b'] }),
      task({ id: 'b', label: 'B', dependsOn: ['a'] })
    ]
    expect(dependencyCount('a', tasks)).toBe(1)
    expect(shellCommandsForTask('a', tasks)).toEqual([])
  })
})
